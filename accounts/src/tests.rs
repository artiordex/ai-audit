use super::*;
use axum::{
    body::Body,
    http::{Method, Request},
};
use http_body_util::BodyExt;
use serde_json::json;
use tower::ServiceExt;

fn synthetic_gate() -> String {
    "a".repeat(64)
}

fn synthetic_password() -> &'static str {
    "synthetic-local-example-123!"
}

fn sample(company: &str, bookmark: bool) -> Value {
    let saved = if bookmark {
        vec![format!("{company}:seoul-ir")]
    } else {
        vec![]
    };
    json!({
        "profile": {"region":"서울","sector":"digital","size":"small",
            "founded":"2025-03-20","services":["SVC-001"]},
        "saved": saved,
        "steps": [],
        "applications": {}
    })
}

struct Fixture {
    _directory: tempfile::TempDir,
    url: String,
    app: Router,
}

impl Fixture {
    async fn new() -> Self {
        let directory = tempfile::tempdir().expect("private temporary database");
        let url = format!(
            "sqlite://{}?mode=rwc",
            directory.path().join("members.db").display()
        );
        let store = Store::open(&url).await.expect("open local fixture");
        let app = router(store, synthetic_gate())
            .await
            .expect("build test router");
        Self {
            _directory: directory,
            url,
            app,
        }
    }

    async fn restart(&mut self) {
        self.app = router(
            Store::open(&self.url).await.expect("reopen fixture"),
            synthetic_gate(),
        )
        .await
        .expect("rebuild test router");
    }

    async fn call(
        &self,
        method: Method,
        uri: &str,
        json: Option<Value>,
        cookie: Option<&str>,
        gate: bool,
    ) -> (StatusCode, HeaderMap, Value) {
        send(&self.app, method, uri, json, cookie, gate).await
    }

    async fn register(&self, username: &str, company: &str) -> (String, Value) {
        let (status, headers, result) = self
            .call(
                Method::POST,
                "/member/register",
                Some(
                    json!({"username":username,"company":company,"password":synthetic_password()}),
                ),
                None,
                true,
            )
            .await;
        assert_eq!(status, StatusCode::OK);
        let cookie = parse_cookie(&headers);
        assert!(
            result["workspaceId"]
                .as_str()
                .is_some_and(|value| lower_hex(value, 32))
        );
        assert_eq!(result["revision"], 0);
        assert!(result["record"].is_null());
        (cookie, result)
    }
}

fn parse_cookie(headers: &HeaderMap) -> String {
    let value = headers
        .get(header::SET_COOKIE)
        .expect("session cookie")
        .to_str()
        .unwrap();
    assert!(value.contains("; HttpOnly;"));
    assert!(value.contains("; SameSite=Strict;"));
    assert!(value.contains("; Path=/member;"));
    assert!(value.contains("Max-Age=28800"));
    let cookie = value.split(';').next().expect("cookie pair");
    assert!(
        cookie
            .strip_prefix("kg_session=")
            .is_some_and(|token| lower_hex(token, 64))
    );
    cookie.to_owned()
}

async fn send(
    app: &Router,
    method: Method,
    uri: &str,
    json: Option<Value>,
    cookie: Option<&str>,
    gate: bool,
) -> (StatusCode, HeaderMap, Value) {
    let mut request = Request::builder().method(method).uri(uri);
    if gate {
        request = request.header("x-kguard-gate", synthetic_gate());
    }
    if let Some(cookie) = cookie {
        request = request.header(header::COOKIE, cookie);
    }
    let body = if let Some(value) = json {
        request = request.header(header::CONTENT_TYPE, "application/json");
        Body::from(serde_json::to_vec(&value).expect("serialize synthetic input"))
    } else {
        Body::empty()
    };
    let response = app
        .clone()
        .oneshot(request.body(body).unwrap())
        .await
        .expect("router response");
    assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
    let (parts, body) = response.into_parts();
    let bytes = body.collect().await.expect("collect response").to_bytes();
    let value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (parts.status, parts.headers, value)
}

#[tokio::test]
async fn login_session_and_record_survive_restart_with_owner_and_version_checks() {
    let mut fixture = Fixture::new().await;
    let (cookie_a, a) = fixture.register("synthetic_alpha", "early").await;
    let (cookie_b, b) = fixture.register("synthetic_beta", "early").await;
    let id_a = a["workspaceId"].as_str().unwrap();
    let id_b = b["workspaceId"].as_str().unwrap();
    assert!(id_a != id_b);
    // Same company category still creates a completely independent workspace.
    let record = sample("early", true);
    let change = json!({"workspaceId":id_a,"revision":0,"record":record});
    let (status, _, _) = fixture
        .call(
            Method::PUT,
            "/member/desk",
            Some(change.clone()),
            Some(&cookie_b),
            true,
        )
        .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _, applied) = fixture
        .call(
            Method::PUT,
            "/member/desk",
            Some(change.clone()),
            Some(&cookie_a),
            true,
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(applied["revision"], 1);
    assert!(applied["record"] == record);
    let (status, _, _) = fixture
        .call(
            Method::PUT,
            "/member/desk",
            Some(change),
            Some(&cookie_a),
            true,
        )
        .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _, untouched) = fixture
        .call(Method::GET, "/member/session", None, Some(&cookie_b), true)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert!(untouched["record"].is_null());

    fixture.restart().await;
    let (status, _, persisted) = fixture
        .call(Method::GET, "/member/session", None, Some(&cookie_a), true)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert!(persisted["record"] == record);
    assert_eq!(persisted["revision"], 1);

    let (status, _, _) = fixture
        .call(
            Method::POST,
            "/member/login",
            Some(json!({"username":"synthetic_alpha","password":"not-the-password"})),
            None,
            true,
        )
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _, _) = fixture
        .call(
            Method::POST,
            "/member/login",
            Some(json!({"username":"synthetic_unknown","password":"not-the-password"})),
            None,
            true,
        )
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, headers, member) = fixture
        .call(
            Method::POST,
            "/member/login",
            Some(json!({"username":"synthetic_alpha","password":synthetic_password()})),
            Some(&cookie_a),
            true,
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert!(member["workspaceId"] == id_a);
    let rotated = parse_cookie(&headers);
    assert!(cookie_a != rotated);
    let (status, _, _) = fixture
        .call(Method::GET, "/member/session", None, Some(&cookie_a), true)
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let (status, _, _) = fixture
        .call(
            Method::POST,
            "/member/logout",
            Some(json!({"workspaceId":id_b})),
            Some(&rotated),
            true,
        )
        .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, headers, _) = fixture
        .call(
            Method::POST,
            "/member/logout",
            Some(json!({"workspaceId":id_a})),
            Some(&rotated),
            true,
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert!(
        headers[header::SET_COOKIE]
            .to_str()
            .unwrap()
            .contains("Max-Age=0")
    );
    let (status, _, _) = fixture
        .call(Method::GET, "/member/session", None, Some(&rotated), true)
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn gate_and_record_validation_fail_closed_and_one_concurrent_update_wins() {
    let fixture = Fixture::new().await;
    let (status, _, _) = fixture
        .call(Method::GET, "/member/session", None, None, true)
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let registration =
        json!({"username":"synthetic_gamma","company":"team","password":synthetic_password()});
    let (status, _, _) = fixture
        .call(
            Method::POST,
            "/member/register",
            Some(registration.clone()),
            None,
            false,
        )
        .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (cookie, member) = fixture.register("synthetic_gamma", "team").await;
    let (status, _, _) = fixture
        .call(
            Method::POST,
            "/member/register",
            Some(registration),
            None,
            true,
        )
        .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let id = member["workspaceId"].as_str().unwrap();
    let invalid = json!({"workspaceId":id,"revision":0,"record":sample("early",true)});
    let (status, _, _) = fixture
        .call(
            Method::PUT,
            "/member/desk",
            Some(invalid),
            Some(&cookie),
            true,
        )
        .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let update_a = json!({"workspaceId":id,"revision":0,"record":sample("team",true)});
    let update_b = json!({"workspaceId":id,"revision":0,"record":sample("team",false)});
    let (a, b) = tokio::join!(
        fixture.call(
            Method::PUT,
            "/member/desk",
            Some(update_a),
            Some(&cookie),
            true
        ),
        fixture.call(
            Method::PUT,
            "/member/desk",
            Some(update_b),
            Some(&cookie),
            true
        ),
    );
    let mut statuses = [a.0.as_u16(), b.0.as_u16()];
    statuses.sort();
    assert_eq!(statuses, [200, 409]);
    let (status, _, saved) = fixture
        .call(Method::GET, "/member/session", None, Some(&cookie), true)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(saved["revision"], 1);
    let winner = if a.0 == StatusCode::OK { a.2 } else { b.2 };
    assert!(saved["record"] == winner["record"]);
}

#[tokio::test]
async fn password_change_is_atomic_and_a_stale_login_cannot_reopen_a_session() {
    let fixture = Fixture::new().await;
    let store = Store::open(&fixture.url).await.expect("open fixture");
    let workspace = "e".repeat(32);
    let user = "synthetic_change";
    let timestamp = now();
    let first = token_hash(&random_hex(32).unwrap());
    let other = token_hash(&random_hex(32).unwrap());
    let retired = token_hash(&random_hex(32).unwrap());
    let original = "fixture-original";
    let replacement = "fixture-replacement";
    store
        .register(
            user,
            original,
            &workspace,
            "early",
            &first,
            timestamp + 600,
            timestamp,
            None,
            None,
        )
        .await
        .unwrap();
    assert!(
        store
            .login(user, original, &other, timestamp + 600, timestamp, None)
            .await
            .unwrap()
            .is_some()
    );
    // The initiating token disappeared while the replacement was prepared.
    assert!(
        !store
            .change_password(&retired, &workspace, original, replacement)
            .await
            .unwrap()
    );
    assert!(store.password_hash(user).await.unwrap().as_deref() == Some(original));
    assert!(store.active(&first, now()).await.unwrap());
    assert!(store.active(&other, now()).await.unwrap());
    assert!(
        store
            .change_password(&first, &workspace, original, replacement)
            .await
            .unwrap()
    );
    assert!(!store.active(&first, now()).await.unwrap());
    assert!(!store.active(&other, now()).await.unwrap());
    assert!(
        store
            .login(user, original, &retired, timestamp + 600, timestamp, None)
            .await
            .unwrap()
            .is_none()
    );
    assert!(!store.active(&retired, now()).await.unwrap());
    let member = store
        .login(
            user,
            replacement,
            &retired,
            timestamp + 600,
            timestamp,
            None,
        )
        .await
        .unwrap()
        .expect("fresh login");
    assert!(member.workspace_id == workspace && member.revision == 0);
}

#[tokio::test]
async fn expired_sessions_are_rejected_by_storage_and_http() {
    let fixture = Fixture::new().await;
    let store = Store::open(&fixture.url).await.expect("open fixture");
    let token = random_hex(32).unwrap();
    let member = store
        .register(
            "synthetic_expired",
            "unused-test-hash",
            &"c".repeat(32),
            "early",
            &token_hash(&token),
            now() - 1,
            now() - 2,
            None,
            None,
        )
        .await
        .unwrap();
    let cookie = format!("kg_session={token}");
    let (status, _, _) = fixture
        .call(Method::GET, "/member/session", None, Some(&cookie), true)
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(
        store
            .update(
                &token_hash(&token),
                &member.workspace_id,
                0,
                &sample("early", true),
                now()
            )
            .await
            .unwrap()
            .is_none()
    );
    assert!(
        !store
            .logout(&token_hash(&token), &member.workspace_id, now())
            .await
            .unwrap()
    );
}

#[test]
fn credentials_and_cookie_shape_are_bounded() {
    assert!(username_valid("abcd"));
    for bad in [
        "abc",
        "Aaaa",
        "aaaa@",
        "a-bc",
        "a bcd",
        "aaaaaaaaaaaaaaaaaaaaaaaaa",
    ] {
        assert!(!username_valid(bad));
    }
    assert!(!password_valid("short"));
    assert!(password_valid(&"a".repeat(128)));
    assert!(!password_valid(&"a".repeat(129)));
    let mut headers = HeaderMap::new();
    let raw = "d".repeat(64);
    headers.insert(
        header::COOKIE,
        HeaderValue::from_str(&format!("kg_session={raw}")).unwrap(),
    );
    assert!(cookie_hash(&headers).is_some_and(|hash| hash == token_hash(&raw)));
    headers.append(
        header::COOKIE,
        HeaderValue::from_static("kg_session=invalid"),
    );
    assert!(cookie_hash(&headers).is_none());
}

#[tokio::test]
async fn verified_social_subject_is_provider_scoped_and_password_disabled() {
    let mut fixture = Fixture::new().await;
    let identity = json!({"provider":"demo-kakao","subjectKey":"1".repeat(64),"company":"early"});
    let path = "/internal/social";
    for (gate, body, expected) in [
        (false, identity.clone(), StatusCode::FORBIDDEN),
        (
            true,
            json!({"provider":"fake","subjectKey":"1".repeat(64)}),
            StatusCode::BAD_REQUEST,
        ),
        (
            true,
            json!({"provider":"kakao","subjectKey":"unverified"}),
            StatusCode::BAD_REQUEST,
        ),
        (
            true,
            json!({"provider":"demo-kakao","subjectKey":"1".repeat(64)}),
            StatusCode::NOT_FOUND,
        ),
    ] {
        assert_eq!(
            fixture
                .call(Method::POST, path, Some(body), None, gate)
                .await
                .0,
            expected
        );
    }
    let (code, headers, member) = fixture
        .call(Method::POST, path, Some(identity), None, true)
        .await;
    assert_eq!(code, StatusCode::CREATED);
    let old = parse_cookie(&headers);
    assert!(member.get("subjectKey").is_none());
    let login = json!({"username":member["username"],"password":synthetic_password()});
    assert_eq!(
        fixture
            .call(Method::POST, "/member/login", Some(login), None, true)
            .await
            .0,
        StatusCode::UNAUTHORIZED
    );
    fixture.restart().await;
    let (code, _, reopened) = fixture
        .call(
            Method::POST,
            path,
            Some(json!({"provider":"demo-kakao","subjectKey":"1".repeat(64),"company":"growth"})),
            Some(&old),
            true,
        )
        .await;
    assert_eq!(code, StatusCode::OK);
    assert!(member == reopened);
    assert_eq!(
        fixture
            .call(Method::GET, "/member/session", None, Some(&old), true)
            .await
            .0,
        StatusCode::UNAUTHORIZED
    );
    for provider in ["kakao", "demo-google", "demo-naver"] {
        let input = json!({"provider":provider,"subjectKey":"1".repeat(64),"company":"team"});
        let (code, _, other) = fixture
            .call(Method::POST, path, Some(input), None, true)
            .await;
        assert_eq!(code, StatusCode::CREATED);
        assert!(member["workspaceId"] != other["workspaceId"]);
    }
}
