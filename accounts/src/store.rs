use serde::Serialize;
use serde_json::Value;
use sqlx::{
    AnyPool, ConnectOptions, Row,
    any::{AnyConnectOptions, AnyPoolOptions},
};
use std::{str::FromStr, time::Duration};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StoreError {
    Unavailable,
    Duplicate,
}

impl From<sqlx::Error> for StoreError {
    fn from(error: sqlx::Error) -> Self {
        if error
            .as_database_error()
            .is_some_and(|e| e.is_unique_violation())
        {
            Self::Duplicate
        } else {
            Self::Unavailable
        }
    }
}

#[derive(Clone)]
pub struct Store {
    pool: AnyPool,
    sqlite: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    pub username: String,
    pub workspace_id: String,
    pub company: String,
    pub revision: i64,
    pub record: Option<Value>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    expires_at: i64,
    other_sessions: i64,
    can_change_password: bool,
}

const ACCOUNT_COLUMNS: &str = "username, workspace_id, company, revision, record_json";

fn member(row: &sqlx::any::AnyRow) -> Result<Member, StoreError> {
    let json: Option<String> = row.try_get("record_json")?;
    let record = json
        .as_deref()
        .map(serde_json::from_str)
        .transpose()
        .map_err(|_| StoreError::Unavailable)?;
    Ok(Member {
        username: row.try_get("username")?,
        workspace_id: row.try_get("workspace_id")?,
        company: row.try_get("company")?,
        revision: row.try_get("revision")?,
        record,
    })
}

fn connection(url: &str) -> Result<AnyConnectOptions, StoreError> {
    if url.starts_with("postgres://") || url.starts_with("postgresql://") {
        let parsed = url::Url::parse(url).map_err(|_| StoreError::Unavailable)?;
        // This development service has a deliberately restricted database target.
        if !matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
            || parsed.query_pairs().any(|(key, _)| key != "sslmode")
        {
            return Err(StoreError::Unavailable);
        }
    } else if !url.starts_with("sqlite:") {
        return Err(StoreError::Unavailable);
    }
    AnyConnectOptions::from_str(url)
        .map(ConnectOptions::disable_statement_logging)
        .map_err(Into::into)
}

impl Store {
    pub async fn ready(&self) -> Result<(), StoreError> {
        sqlx::query("SELECT m.revision, s.expires_at, i.provider FROM kg_member m JOIN kg_session s ON m.username=s.username LEFT JOIN kg_social i ON m.username=i.username WHERE 1=0")
            .execute(&self.pool).await?;
        Ok(())
    }

    pub async fn open(url: &str) -> Result<Self, StoreError> {
        sqlx::any::install_default_drivers();
        let sqlite = url.starts_with("sqlite:");
        let pool = AnyPoolOptions::new()
            .max_connections(if sqlite { 1 } else { 16 })
            .acquire_timeout(Duration::from_secs(4))
            .connect_with(connection(url)?)
            .await?;
        let mut migration = pool.begin().await?;
        if !sqlite {
            // Prevent concurrent application replicas from racing to create tables.
            sqlx::query("DO $$ BEGIN PERFORM pg_advisory_xact_lock(8247261847281); END $$")
                .execute(&mut *migration)
                .await?;
        }
        // The schema is portable across the isolated SQLite test database and PostgreSQL.
        // All workspace rows are owned by exactly one account.
        sqlx::query(
            "CREATE TABLE IF NOT EXISTS kg_member (
                username TEXT PRIMARY KEY NOT NULL,
                password_hash TEXT NOT NULL,
                workspace_id TEXT NOT NULL UNIQUE,
                company TEXT NOT NULL CHECK(company IN ('early','growth','team')),
                revision BIGINT NOT NULL DEFAULT 0 CHECK(revision >= 0 AND revision <= 9007199254740991),
                record_json TEXT
            )",
        )
        .execute(&mut *migration)
        .await?;
        sqlx::query(
            "CREATE TABLE IF NOT EXISTS kg_session (
                token_hash TEXT PRIMARY KEY NOT NULL,
                username TEXT NOT NULL REFERENCES kg_member(username) ON DELETE CASCADE,
                expires_at BIGINT NOT NULL
            )",
        )
        .execute(&mut *migration)
        .await?;
        sqlx::query(
            "CREATE TABLE IF NOT EXISTS kg_social (
                provider TEXT NOT NULL,
                subject_key TEXT NOT NULL,
                username TEXT NOT NULL UNIQUE REFERENCES kg_member(username) ON DELETE CASCADE,
                PRIMARY KEY (provider, subject_key)
            )",
        )
        .execute(&mut *migration)
        .await?;
        sqlx::query("CREATE INDEX IF NOT EXISTS kg_session_expiry ON kg_session(expires_at)")
            .execute(&mut *migration)
            .await?;
        if !sqlite {
            sqlx::query(
                "CREATE INDEX IF NOT EXISTS kg_session_owner ON kg_session(username,expires_at)",
            )
            .execute(&mut *migration)
            .await?;
        }
        migration.commit().await?;
        Ok(Self { pool, sqlite })
    }

    pub async fn register(
        &self,
        username: &str,
        password_hash: &str,
        workspace_id: &str,
        company: &str,
        token_hash: &str,
        expires_at: i64,
        now: i64,
        previous_token_hash: Option<&str>,
        identity: Option<(&str, &str)>,
    ) -> Result<Member, StoreError> {
        let mut tx = self.pool.begin().await?;
        let insert = format!(
            "INSERT INTO kg_member (username,password_hash,workspace_id,company) VALUES ($1,$2,$3,$4) RETURNING {ACCOUNT_COLUMNS}"
        );
        let row = sqlx::query(&insert)
            .bind(username)
            .bind(password_hash)
            .bind(workspace_id)
            .bind(company)
            .fetch_one(&mut *tx)
            .await?;
        let member = member(&row)?;
        if let Some((provider, subject)) = identity {
            sqlx::query("INSERT INTO kg_social(provider,subject_key,username) VALUES ($1,$2,$3)")
                .bind(provider)
                .bind(subject)
                .bind(username)
                .execute(&mut *tx)
                .await?;
        }
        sqlx::query("DELETE FROM kg_session WHERE expires_at <= $1")
            .bind(now)
            .execute(&mut *tx)
            .await?;
        if let Some(previous) = previous_token_hash {
            sqlx::query("DELETE FROM kg_session WHERE token_hash = $1")
                .bind(previous)
                .execute(&mut *tx)
                .await?;
        }
        sqlx::query("INSERT INTO kg_session(token_hash,username,expires_at) VALUES ($1,$2,$3)")
            .bind(token_hash)
            .bind(username)
            .bind(expires_at)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(member)
    }

    pub async fn identity(
        &self,
        provider: &str,
        subject: &str,
    ) -> Result<Option<String>, StoreError> {
        sqlx::query_scalar("SELECT username FROM kg_social WHERE provider=$1 AND subject_key=$2")
            .bind(provider)
            .bind(subject)
            .fetch_optional(&self.pool)
            .await
            .map_err(Into::into)
    }

    pub async fn password_hash(&self, username: &str) -> Result<Option<String>, StoreError> {
        sqlx::query_scalar(
            "SELECT password_hash FROM kg_member WHERE username = $1 AND password_hash <> '!'",
        )
        .bind(username)
        .fetch_optional(&self.pool)
        .await
        .map_err(Into::into)
    }

    pub async fn login(
        &self,
        username: &str,
        verified_hash: &str,
        token_hash: &str,
        expires_at: i64,
        now: i64,
        previous_token_hash: Option<&str>,
    ) -> Result<Option<Member>, StoreError> {
        let mut tx = self.pool.begin().await?;
        // A password verification can overlap a change on another replica.
        // Bind session creation to the exact credential that was checked.
        let select = format!(
            "UPDATE kg_member SET revision=revision WHERE username=$1 AND password_hash=$2 RETURNING {ACCOUNT_COLUMNS}"
        );
        let row = sqlx::query(&select)
            .bind(username)
            .bind(verified_hash)
            .fetch_optional(&mut *tx)
            .await?;
        let Some(row) = row else {
            tx.rollback().await?;
            return Ok(None);
        };
        let member = member(&row)?;
        sqlx::query("DELETE FROM kg_session WHERE expires_at <= $1")
            .bind(now)
            .execute(&mut *tx)
            .await?;
        if let Some(previous) = previous_token_hash {
            sqlx::query("DELETE FROM kg_session WHERE token_hash = $1")
                .bind(previous)
                .execute(&mut *tx)
                .await?;
        }
        sqlx::query("INSERT INTO kg_session(token_hash,username,expires_at) VALUES ($1,$2,$3)")
            .bind(token_hash)
            .bind(username)
            .bind(expires_at)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(Some(member))
    }

    pub async fn change_password(
        &self,
        token_hash: &str,
        workspace_id: &str,
        verified_hash: &str,
        replacement_hash: &str,
    ) -> Result<bool, StoreError> {
        let mut tx = self.pool.begin().await?;
        // Lock the same owner as login, and recheck the initiating session
        // after acquiring that lock. A lost session rolls back the update.
        let owner: Option<String> = sqlx::query_scalar(
            "UPDATE kg_member SET password_hash=$1
             WHERE workspace_id=$2 AND password_hash=$3 AND password_hash<>'!' RETURNING username",
        )
        .bind(replacement_hash)
        .bind(workspace_id)
        .bind(verified_hash)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(owner) = owner else {
            tx.rollback().await?;
            return Ok(false);
        };
        let caller = sqlx::query(
            "DELETE FROM kg_session WHERE token_hash=$1 AND username=$2 AND expires_at>$3",
        )
        .bind(token_hash)
        .bind(&owner)
        .bind(crate::now())
        .execute(&mut *tx)
        .await?;
        if caller.rows_affected() != 1 {
            tx.rollback().await?;
            return Ok(false);
        }
        sqlx::query("DELETE FROM kg_session WHERE username=$1")
            .bind(owner)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(true)
    }

    pub async fn session(&self, token_hash: &str, now: i64) -> Result<Option<Member>, StoreError> {
        let row = sqlx::query(
            "SELECT m.username, m.workspace_id, m.company, m.revision, m.record_json
             FROM kg_member m JOIN kg_session s ON m.username = s.username
             WHERE s.token_hash = $1 AND s.expires_at > $2",
        )
        .bind(token_hash)
        .bind(now)
        .fetch_optional(&self.pool)
        .await?;
        row.as_ref().map(member).transpose()
    }

    // A visible browser can detect revocation without reading a potentially
    // large workspace record. Neither check extends the absolute lifetime.
    pub async fn active(&self, token_hash: &str, now: i64) -> Result<bool, StoreError> {
        let row = sqlx::query("SELECT 1 FROM kg_session WHERE token_hash=$1 AND expires_at>$2")
            .bind(token_hash)
            .bind(now)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.is_some())
    }

    pub async fn session_info(
        &self,
        token_hash: &str,
        now: i64,
    ) -> Result<Option<SessionInfo>, StoreError> {
        let row = sqlx::query(
            "SELECT s.expires_at, CAST(CASE WHEN m.password_hash='!' THEN 0 ELSE 1 END AS BIGINT) AS local_login,
                (SELECT COUNT(*) FROM kg_session other
                WHERE other.username=s.username AND other.expires_at>$2
                AND other.token_hash<>s.token_hash) AS other_sessions
             FROM kg_session s JOIN kg_member m ON m.username=s.username
             WHERE s.token_hash=$1 AND s.expires_at>$2",
        )
        .bind(token_hash)
        .bind(now)
        .fetch_optional(&self.pool)
        .await?;
        row.map(|row| {
            Ok(SessionInfo {
                expires_at: row.try_get("expires_at")?,
                other_sessions: row.try_get("other_sessions")?,
                can_change_password: row.try_get::<i64, _>("local_login")? == 1,
            })
        })
        .transpose()
    }

    pub async fn close_other_sessions(
        &self,
        token_hash: &str,
        workspace_id: &str,
    ) -> Result<Option<u64>, StoreError> {
        let mut tx = self.pool.begin().await?;
        // Serialize competing requests for the same account on both engines.
        // Recheck the caller after acquiring the lock, without changing their
        // revision or granting a new cookie. A losing caller has been revoked.
        sqlx::query("UPDATE kg_member SET revision=revision WHERE workspace_id=$1")
            .bind(workspace_id)
            .execute(&mut *tx)
            .await?;
        let now = crate::now();
        let owner: Option<String> = sqlx::query_scalar(
            "SELECT s.username FROM kg_session s JOIN kg_member m ON m.username=s.username
             WHERE m.workspace_id=$1 AND s.token_hash=$2 AND s.expires_at>$3",
        )
        .bind(workspace_id)
        .bind(token_hash)
        .bind(now)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(owner) = owner else {
            tx.rollback().await?;
            return Ok(None);
        };
        let result = sqlx::query(
            "DELETE FROM kg_session WHERE username=$1 AND token_hash<>$2 AND expires_at>$3",
        )
        .bind(owner)
        .bind(token_hash)
        .bind(now)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(Some(result.rows_affected()))
    }

    pub async fn update(
        &self,
        token_hash: &str,
        workspace_id: &str,
        revision: i64,
        record: &Value,
        now: i64,
    ) -> Result<Option<Member>, StoreError> {
        let serialized = serde_json::to_string(record).map_err(|_| StoreError::Unavailable)?;
        // In PostgreSQL a waiting UPDATE can otherwise see a pre-revocation
        // session snapshot. Read the session after taking the owner lock.
        let mut tx = self.pool.begin().await?;
        if !self.sqlite {
            sqlx::query("SELECT revision FROM kg_member WHERE workspace_id=$1 FOR UPDATE")
                .bind(workspace_id)
                .fetch_optional(&mut *tx)
                .await?;
        }
        let statement = format!(
            "UPDATE kg_member SET revision = revision + 1, record_json = $1
             WHERE workspace_id = $2 AND revision = $3 AND revision < 9007199254740991
             AND EXISTS (SELECT 1 FROM kg_session s
             WHERE s.token_hash = $4 AND s.expires_at > $5 AND s.username = kg_member.username)
             RETURNING {ACCOUNT_COLUMNS}"
        );
        let row = sqlx::query(&statement)
            .bind(serialized)
            .bind(workspace_id)
            .bind(revision)
            .bind(token_hash)
            .bind(now.max(crate::now()))
            .fetch_optional(&mut *tx)
            .await?;
        let updated = row.as_ref().map(member).transpose()?;
        tx.commit().await?;
        Ok(updated)
    }

    pub async fn logout(
        &self,
        token_hash: &str,
        workspace_id: &str,
        now: i64,
    ) -> Result<bool, StoreError> {
        let result = sqlx::query(
            "DELETE FROM kg_session WHERE token_hash = $1 AND expires_at > $2
             AND EXISTS (SELECT 1 FROM kg_member m
                WHERE m.workspace_id = $3 AND m.username = kg_session.username)",
        )
        .bind(token_hash)
        .bind(now)
        .bind(workspace_id)
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected() == 1)
    }
}
