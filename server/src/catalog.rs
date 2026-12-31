use crate::domain::{Criterion, Topic, valid_criterion_id, valid_date, valid_text};
use chrono::DateTime;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, path::Path, time::Duration};

type Result<T> = std::result::Result<T, &'static str>;

pub const STALE: &str = "법령 목록이 변경되었습니다. 새로고침 후 다시 검토하세요.";
const INVALID: &str = "법령 메타데이터의 형식 또는 출처를 확인하세요.";
const CONFLICT: &str = "동일 판본에 기존 정보와 다른 메타데이터가 있습니다.";
const DB_ERROR: &str = "법령 목록 저장 또는 조회에 실패했습니다.";
const MAX_EDITIONS: usize = 500;
const MAX_BATCH: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PortalRecord {
    pub kind: String,
    pub serial: String,
    pub law_id: String,
    pub title: String,
    pub agency: String,
    pub url: String,
    pub published: String,
    pub effective: String,
    pub number: String,
    pub change: String,
    pub checked_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CriteriaPack {
    pub topic: Topic,
    pub summary: String,
    pub criteria: Vec<Criterion>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Origin {
    Reference,
    Kpick,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Edition {
    pub record: PortalRecord,
    pub origin: Origin,
    pub pack: Option<CriteriaPack>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Catalog {
    pub revision: u64,
    pub editions: Vec<Edition>,
}

pub struct Store {
    connection: Connection,
}

fn digits(value: &str) -> Option<&str> {
    if value.is_empty() || value.len() > 32 || !value.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    let normalized = value.trim_start_matches('0');
    (!normalized.is_empty()).then_some(normalized)
}

fn valid_kind(value: &str) -> bool {
    matches!(value, "법령" | "행정규칙")
}

// Catalog metadata and criterion descriptions are the only free-text fields.
// Reject credential-shaped strings and format controls at the HTTP boundary as well.
fn safe_text(value: &str, limit: usize) -> bool {
    if !valid_text(value, limit)
        || value.chars().any(|character| {
            matches!(
                character,
                '\u{00ad}' | '\u{061c}' | '\u{06dd}' | '\u{070f}' | '\u{08e2}' | '\u{180e}'
                | '\u{0600}'..='\u{0605}' | '\u{0890}'..='\u{0891}' | '\u{200b}'..='\u{200f}'
                | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2064}' | '\u{2066}'..='\u{206f}'
                | '\u{feff}' | '\u{fff9}'..='\u{fffb}' | '\u{110bd}' | '\u{110cd}'
                | '\u{13430}'..='\u{1343f}' | '\u{1bca0}'..='\u{1bca3}'
                | '\u{1d173}'..='\u{1d17a}' | '\u{e0001}' | '\u{e0020}'..='\u{e007f}'
            )
        })
    {
        return false;
    }
    let lower = value.to_ascii_lowercase();
    if ["http:", "https:", "sk-", "bearer "]
        .iter()
        .any(|pattern| lower.contains(pattern))
    {
        return false;
    }
    // Assignment followed by a value, e.g. api_key=..., OC=...
    let compact: String = lower
        .chars()
        .filter(|character| !character.is_whitespace())
        .collect();
    ![
        "oc=",
        "apikey=",
        "api_key=",
        "api-key=",
        "servicekey=",
        "service_key=",
        "service-key=",
        "token=",
    ]
    .iter()
    .any(|pattern| compact.contains(pattern))
}

fn optional_text(value: &str, limit: usize) -> bool {
    value.is_empty() || safe_text(value, limit)
}

fn valid_timestamp(value: &str) -> bool {
    let Some(day) = value.get(..10) else {
        return false;
    };
    if value.len() > 40 || !valid_date(day) || value.as_bytes().get(10) != Some(&b'T') {
        return false;
    }
    DateTime::parse_from_rfc3339(value)
        .is_ok_and(|timestamp| chrono::Timelike::nanosecond(&timestamp) < 1_000_000_000)
}

fn optional_date(value: &str) -> bool {
    value.is_empty() || valid_date(value)
}

fn valid_url(record: &PortalRecord) -> bool {
    let prefix = "https://www.law.go.kr/LSW/";
    match record.kind.as_str() {
        "법령" => record.url == format!("{prefix}lsInfoP.do?lsiSeq={}", record.serial),
        "행정규칙" => ["admRulInfoP.do", "admRulLsInfoP.do"]
            .iter()
            .any(|path| record.url == format!("{prefix}{path}?admRulSeq={}", record.serial)),
        _ => false,
    }
}

pub fn validate_record(record: &PortalRecord) -> Result<()> {
    if !valid_kind(&record.kind)
        || digits(&record.serial).is_none()
        || (!record.law_id.is_empty() && digits(&record.law_id).is_none())
        || !valid_url(record)
        || !safe_text(&record.title, 240)
        || !optional_text(&record.agency, 120)
        || !optional_text(&record.number, 80)
        || !optional_text(&record.change, 80)
        || !optional_date(&record.published)
        || !optional_date(&record.effective)
        || !valid_timestamp(&record.checked_at)
    {
        return Err(INVALID);
    }
    Ok(())
}

fn validate_pack(record: &PortalRecord, pack: &CriteriaPack) -> Result<()> {
    if record.published.is_empty() || record.effective.is_empty() || record.number.is_empty() {
        return Err("기준 작성 전 공포·발령일, 시행일, 공포·발령번호를 확인하세요.");
    }
    if !safe_text(&pack.summary, 400) || !(1..=12).contains(&pack.criteria.len()) {
        return Err("요약을 작성하고 검토 기준을 1~12개 등록하세요.");
    }
    let mut ids = HashSet::new();
    for criterion in &pack.criteria {
        if !valid_criterion_id(&criterion.id)
            || !ids.insert(criterion.id.as_str())
            || !safe_text(&criterion.article, 80)
            || !safe_text(&criterion.question, 180)
            || !safe_text(&criterion.action, 180)
        {
            return Err("검토 기준 ID나 조항, 질문, 대응 조치를 확인하세요.");
        }
    }
    Ok(())
}

fn normalized_number(value: &str) -> Option<String> {
    let compact: String = value
        .chars()
        .filter(|character| !character.is_whitespace())
        .collect();
    let without_prefix = compact.strip_prefix('제').unwrap_or(&compact);
    let without_suffix = without_prefix.strip_suffix('호').unwrap_or(without_prefix);
    digits(without_suffix).map(ToOwned::to_owned)
}

fn equivalent_number(left: &str, right: &str) -> bool {
    left == right
        || normalized_number(left).is_some_and(|number| normalized_number(right) == Some(number))
}

fn merge_field(
    existing: &mut String,
    incoming: &str,
    pinned: bool,
    equivalent: fn(&str, &str) -> bool,
) -> Result<()> {
    if incoming.is_empty() || equivalent(existing, incoming) {
        return Ok(());
    }
    if existing.is_empty() && !pinned {
        *existing = incoming.to_owned();
        return Ok(());
    }
    Err(CONFLICT)
}

// The key identifies one edition. A repeated observation can fill missing
// metadata before a pack is attached. Its first validated URL and check time
// remain the provenance of the catalog entry.
fn merge_record(existing: &mut Edition, incoming: &PortalRecord) -> Result<()> {
    let record = &mut existing.record;
    let pinned = existing.pack.is_some() || existing.origin == Origin::Reference;
    if record.title != incoming.title {
        return Err(CONFLICT);
    }
    merge_field(
        &mut record.law_id,
        &incoming.law_id,
        false,
        |left, right| {
            left == right || digits(left).is_some_and(|value| digits(right) == Some(value))
        },
    )?;
    for (field, value) in [
        (&mut record.agency, incoming.agency.as_str()),
        (&mut record.published, incoming.published.as_str()),
        (&mut record.effective, incoming.effective.as_str()),
        (&mut record.change, incoming.change.as_str()),
    ] {
        merge_field(field, value, pinned, |left, right| left == right)?;
    }
    merge_field(
        &mut record.number,
        &incoming.number,
        pinned,
        equivalent_number,
    )
}

fn revision(connection: &Connection) -> Result<u64> {
    connection
        .query_row(
            "SELECT revision FROM catalog_meta WHERE id = 1",
            [],
            |row| row.get(0),
        )
        .map_err(|_| DB_ERROR)
}

fn require_revision(connection: &Connection, expected: u64) -> Result<()> {
    if revision(connection)? == expected {
        Ok(())
    } else {
        Err(STALE)
    }
}

fn bump(connection: &Connection) -> Result<()> {
    connection
        .execute(
            "UPDATE catalog_meta SET revision = revision + 1 WHERE id = 1",
            [],
        )
        .map_err(|_| DB_ERROR)?;
    Ok(())
}

fn lookup(connection: &Connection, kind: &str, key: &str) -> Result<Option<Edition>> {
    let payload: Option<String> = connection
        .query_row(
            "SELECT payload FROM editions WHERE kind = ?1 AND serial = ?2",
            params![kind, key],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| DB_ERROR)?;
    payload
        .map(|json| serde_json::from_str(&json).map_err(|_| DB_ERROR))
        .transpose()
}

fn put(connection: &Connection, edition: &Edition) -> Result<()> {
    let key = digits(&edition.record.serial).ok_or(INVALID)?;
    let json = serde_json::to_string(edition).map_err(|_| DB_ERROR)?;
    connection
        .execute(
            "INSERT INTO editions (kind, serial, payload) VALUES (?1, ?2, ?3)
             ON CONFLICT(kind, serial) DO UPDATE SET payload = excluded.payload",
            params![edition.record.kind, key, json],
        )
        .map_err(|_| DB_ERROR)?;
    let count: usize = connection
        .query_row("SELECT count(*) FROM editions", [], |row| row.get(0))
        .map_err(|_| DB_ERROR)?;
    if count > MAX_EDITIONS {
        return Err("법령 판본 저장 한도를 초과했습니다.");
    }
    Ok(())
}

fn read_catalog(connection: &Connection) -> Result<Catalog> {
    let revision = revision(connection)?;
    let mut statement = connection
        .prepare("SELECT payload FROM editions")
        .map_err(|_| DB_ERROR)?;
    let rows = statement
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|_| DB_ERROR)?;
    let mut editions = Vec::new();
    for row in rows {
        let edition: Edition =
            serde_json::from_str(&row.map_err(|_| DB_ERROR)?).map_err(|_| DB_ERROR)?;
        editions.push(edition);
    }
    editions.sort_by(|left, right| {
        left.record
            .title
            .cmp(&right.record.title)
            .then_with(|| right.record.effective.cmp(&left.record.effective))
            .then_with(|| right.record.published.cmp(&left.record.published))
            .then_with(|| left.record.kind.cmp(&right.record.kind))
            .then_with(|| left.record.serial.cmp(&right.record.serial))
    });
    Ok(Catalog { revision, editions })
}

impl Store {
    pub fn open(path: &Path, reference_json: &[u8]) -> Result<Self> {
        let references: Vec<Edition> =
            serde_json::from_slice(reference_json).map_err(|_| "공개 참고 기준 파일 형식 오류")?;
        if references.len() > MAX_EDITIONS {
            return Err("공개 참고 기준 파일의 판본 수 한도 초과");
        }
        if let Some(parent) = path.parent()
            && !parent.as_os_str().is_empty()
        {
            std::fs::create_dir_all(parent).map_err(|_| DB_ERROR)?;
        }
        let mut connection = Connection::open(path).map_err(|_| DB_ERROR)?;
        connection
            .busy_timeout(Duration::from_secs(3))
            .map_err(|_| DB_ERROR)?;
        connection
            .execute_batch(
                "CREATE TABLE IF NOT EXISTS catalog_meta (
                id INTEGER PRIMARY KEY CHECK(id = 1),
                revision INTEGER NOT NULL CHECK(revision >= 0)
             );
             INSERT OR IGNORE INTO catalog_meta (id, revision) VALUES (1, 0);
             CREATE TABLE IF NOT EXISTS editions (
                kind TEXT NOT NULL,
                serial TEXT NOT NULL,
                payload TEXT NOT NULL,
                PRIMARY KEY(kind, serial)
             );",
            )
            .map_err(|_| DB_ERROR)?;
        let transaction = connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| DB_ERROR)?;
        let mut changed = false;
        for reference in references {
            validate_record(&reference.record)?;
            if reference.origin != Origin::Reference {
                return Err("공개 참고 기준 파일에는 출처가 기록된 참고 판본만 허용합니다.");
            }
            let pack = reference
                .pack
                .as_ref()
                .ok_or("공개 참고 기준 파일에 기준이 없습니다.")?;
            validate_pack(&reference.record, pack)?;
            let key = digits(&reference.record.serial).ok_or(INVALID)?;
            if let Some(mut existing) = lookup(&transaction, &reference.record.kind, key)? {
                let original = existing.clone();
                merge_record(&mut existing, &reference.record)?;
                if existing.origin == Origin::Reference {
                    if existing.pack != reference.pack {
                        return Err(CONFLICT);
                    }
                } else if existing.pack.is_some() {
                    // A manual pack must never acquire the provenance of a built-in reference.
                    return Err(CONFLICT);
                } else {
                    existing.origin = Origin::Reference;
                    existing.pack = reference.pack;
                    existing.record = reference.record;
                }
                if original != existing {
                    put(&transaction, &existing)?;
                    changed = true;
                }
            } else {
                put(&transaction, &reference)?;
                changed = true;
            }
        }
        if changed {
            bump(&transaction)?;
        }
        transaction.commit().map_err(|_| DB_ERROR)?;
        Ok(Self { connection })
    }

    pub fn read(&self) -> Result<Catalog> {
        let transaction = self
            .connection
            .unchecked_transaction()
            .map_err(|_| DB_ERROR)?;
        let catalog = read_catalog(&transaction)?;
        transaction.commit().map_err(|_| DB_ERROR)?;
        Ok(catalog)
    }

    pub fn ingest(&mut self, expected: u64, records: Vec<PortalRecord>) -> Result<Catalog> {
        if records.is_empty() || records.len() > MAX_BATCH {
            return Err("법령 가져오기는 1~200건 범위에서 가능합니다.");
        }
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| DB_ERROR)?;
        require_revision(&transaction, expected)?;
        let mut changed = false;
        for record in records {
            validate_record(&record)?;
            let key = digits(&record.serial).ok_or(INVALID)?;
            if let Some(mut existing) = lookup(&transaction, &record.kind, key)? {
                let original = existing.clone();
                merge_record(&mut existing, &record)?;
                if existing != original {
                    put(&transaction, &existing)?;
                    changed = true;
                }
            } else {
                put(
                    &transaction,
                    &Edition {
                        record,
                        origin: Origin::Kpick,
                        pack: None,
                    },
                )?;
                changed = true;
            }
        }
        if changed {
            bump(&transaction)?;
        }
        let catalog = read_catalog(&transaction)?;
        transaction.commit().map_err(|_| DB_ERROR)?;
        Ok(catalog)
    }

    pub fn attach(
        &mut self,
        expected: u64,
        kind: String,
        serial: String,
        pack: CriteriaPack,
    ) -> Result<Catalog> {
        if !valid_kind(&kind) {
            return Err(INVALID);
        }
        let key = digits(&serial).ok_or(INVALID)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| DB_ERROR)?;
        require_revision(&transaction, expected)?;
        let mut edition =
            lookup(&transaction, &kind, key)?.ok_or("법령 판본을 찾을 수 없습니다.")?;
        if edition.origin != Origin::Kpick || edition.pack.is_some() {
            return Err("기준이 등록된 판본은 수정할 수 없습니다.");
        }
        validate_pack(&edition.record, &pack)?;
        edition.pack = Some(pack);
        put(&transaction, &edition)?;
        bump(&transaction)?;
        let catalog = read_catalog(&transaction)?;
        transaction.commit().map_err(|_| DB_ERROR)?;
        Ok(catalog)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{Priority, Tag};

    fn record(serial: &str) -> PortalRecord {
        PortalRecord {
            kind: "법령".into(),
            serial: serial.into(),
            law_id: String::new(),
            title: "예시 법령".into(),
            agency: "예시 기관".into(),
            url: format!("https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq={serial}"),
            published: "2026-10-01".into(),
            effective: "2027-01-01".into(),
            number: "제123호".into(),
            change: "제정".into(),
            checked_at: "2026-12-26T10:20:30+09:00".into(),
        }
    }

    fn pack() -> CriteriaPack {
        CriteriaPack {
            topic: Topic::Ai,
            summary: "합성 검토 기준".into(),
            criteria: vec![Criterion {
                id: "AI-01".into(),
                article: "제1조 제1항".into(),
                tag: Tag::Generative,
                question: "예시 서비스의 적용 범위를 확인했습니까?".into(),
                action: "가상 검토 기록을 작성합니다.".into(),
                priority: Priority::High,
            }],
        }
    }

    fn memory() -> Store {
        Store::open(Path::new(":memory:"), b"[]").unwrap()
    }

    #[test]
    fn duplicate_observations_merge_and_preserve_editions() {
        let mut store = memory();
        let current = record("123");
        let snapshot = store
            .ingest(0, vec![current.clone(), current.clone()])
            .unwrap();
        assert_eq!(snapshot.revision, 1);
        assert_eq!(snapshot.editions.len(), 1);
        assert_eq!(store.ingest(1, vec![current.clone()]).unwrap(), snapshot);
        let mut api = record("000123");
        api.law_id = "0007".into();
        api.number = "00123".into();
        api.checked_at = "2026-12-26T12:20:30+09:00".into();
        let next = store.ingest(1, vec![api.clone()]).unwrap();
        assert_eq!(next.revision, 2);
        assert_eq!(next.editions.len(), 1);
        assert_eq!(next.editions[0].record.law_id, "0007");
        assert_eq!(next.editions[0].record.checked_at, current.checked_at);
        api.law_id = "7".into();
        let extended = store.ingest(2, vec![api, record("124")]).unwrap();
        assert_eq!(extended.revision, 3);
        assert_eq!(extended.editions.len(), 2);
    }

    #[test]
    fn same_serial_different_kind_and_admin_urls() {
        let mut store = memory();
        let mut admin = record("000123");
        admin.kind = "행정규칙".into();
        admin.url = format!(
            "https://www.law.go.kr/LSW/admRulLsInfoP.do?admRulSeq={}",
            admin.serial
        );
        let snapshot = store.ingest(0, vec![record("123"), admin.clone()]).unwrap();
        assert_eq!(snapshot.editions.len(), 2);
        admin.url = format!(
            "https://www.law.go.kr/LSW/admRulInfoP.do?admRulSeq={}",
            admin.serial
        );
        assert_eq!(store.ingest(1, vec![admin]).unwrap(), snapshot);
    }

    #[test]
    fn malformed_or_conflicting_batch_rolls_back() {
        let mut store = memory();
        let snapshot = store.ingest(0, vec![record("123")]).unwrap();
        let mut conflict = record("0123");
        conflict.effective = "2027-02-01".into();
        assert_eq!(
            store.ingest(1, vec![record("124"), conflict]),
            Err(CONFLICT)
        );
        assert_eq!(store.read().unwrap(), snapshot);
        let mut forged = record("126");
        forged.url.push_str("&OC=hidden");
        assert_eq!(store.ingest(1, vec![record("125"), forged]), Err(INVALID));
        assert_eq!(store.read().unwrap(), snapshot);
        assert_eq!(store.ingest(0, vec![record("128")]), Err(STALE));
        assert_eq!(store.read().unwrap(), snapshot);
    }

    #[test]
    fn attach_requires_complete_metadata_and_keeps_pack_pinned() {
        let mut store = memory();
        let mut incomplete = record("123");
        incomplete.effective.clear();
        store.ingest(0, vec![incomplete]).unwrap();
        assert!(
            store
                .attach(1, "법령".into(), "123".into(), pack())
                .is_err()
        );
        let complete = record("123");
        let snapshot = store.ingest(1, vec![complete.clone()]).unwrap();
        assert_eq!(snapshot.revision, 2);
        let attached = store
            .attach(2, "법령".into(), "000123".into(), pack())
            .unwrap();
        assert_eq!(attached.revision, 3);
        assert_eq!(attached.editions[0].pack, Some(pack()));
        assert!(
            store
                .attach(3, "법령".into(), "123".into(), pack())
                .is_err()
        );
        assert_eq!(store.ingest(3, vec![complete.clone()]).unwrap(), attached);
        let mut conflicting = complete;
        conflicting.number = "제124호".into();
        assert_eq!(store.ingest(3, vec![conflicting]), Err(CONFLICT));
        let mut next = record("124");
        next.number = "제124호".into();
        let snapshot = store.ingest(3, vec![next]).unwrap();
        assert_eq!(snapshot.editions.len(), 2);
        assert_eq!(
            snapshot
                .editions
                .iter()
                .find(|e| e.record.serial == "124")
                .unwrap()
                .pack,
            None
        );
    }

    #[test]
    fn reference_seed_and_manual_entries_survive_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("catalog.sqlite");
        let reference = Edition {
            record: record("100"),
            origin: Origin::Reference,
            pack: Some(pack()),
        };
        let bytes = serde_json::to_vec(&vec![reference.clone()]).unwrap();
        let snapshot = {
            let mut store = Store::open(&path, &bytes).unwrap();
            assert_eq!(store.read().unwrap().revision, 1);
            assert!(
                store
                    .attach(1, "법령".into(), "100".into(), pack())
                    .is_err()
            );
            store.ingest(1, vec![record("101")]).unwrap();
            store
                .attach(2, "법령".into(), "101".into(), pack())
                .unwrap()
        };
        let store = Store::open(&path, &bytes).unwrap();
        assert_eq!(store.read().unwrap(), snapshot);
        assert_eq!(snapshot.editions[0], reference);
        assert_eq!(snapshot.editions[1].origin, Origin::Kpick);
    }

    #[test]
    fn direct_payload_validation_and_closed_shape() {
        let mut row = record("101");
        row.published = "2026-02-30".into();
        assert!(validate_record(&row).is_err());
        row = record("101");
        row.title = "예시 https://example.org".into();
        assert!(validate_record(&row).is_err());
        row = record("101");
        row.title = "예시 OC=secret".into();
        assert!(validate_record(&row).is_err());
        let mut json = serde_json::to_value(record("101")).unwrap();
        json["body"] = serde_json::Value::String("raw text".into());
        assert!(serde_json::from_value::<PortalRecord>(json).is_err());
    }
}
