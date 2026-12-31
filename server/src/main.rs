mod catalog;
mod domain;

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use domain::{ActionRequest, Snapshot};
use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tower_http::services::{ServeDir, ServeFile};

const MAX_SNAPSHOT: usize = 8 * 1024 * 1024;

#[derive(Clone)]
struct AppState {
    workspace: Arc<Mutex<Snapshot>>,
    catalog: Arc<Mutex<catalog::Store>>,
    path: Arc<PathBuf>,
}

impl AppState {
    fn load(path: PathBuf, seed: &Path) -> io::Result<Self> {
        let bytes = match fs::read(&path) {
            Ok(bytes) => bytes,
            Err(err) if err.kind() == io::ErrorKind::NotFound => fs::read(seed)?,
            Err(err) => return Err(err),
        };
        if bytes.len() > MAX_SNAPSHOT {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "워크스페이스 용량 한도 초과",
            ));
        }
        let workspace: Snapshot = serde_json::from_slice(&bytes)
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "워크스페이스 형식 오류"))?;
        let mut db_path = path.as_os_str().to_owned();
        db_path.push(".catalog.sqlite");
        let store = catalog::Store::open(
            Path::new(&db_path),
            include_bytes!("../../data/official.json"),
        )
        .map_err(io::Error::other)?;
        Ok(Self {
            catalog: Arc::new(Mutex::new(store)),
            workspace: Arc::new(Mutex::new(workspace)),
            path: Arc::new(path),
        })
    }
}

#[derive(Debug)]
struct ApiError {
    status: StatusCode,
    message: &'static str,
}

impl ApiError {
    fn invalid(message: &'static str) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            message,
        }
    }

    fn internal() -> Self {
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            message: "저장 또는 서버 처리 오류",
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.status,
            Json(serde_json::json!({"error": self.message})),
        )
            .into_response()
    }
}

fn permitted_authority(value: &str) -> bool {
    use axum::http::uri::Authority;
    value.parse::<Authority>().is_ok_and(|authority| {
        matches!(authority.host(), "127.0.0.1" | "localhost" | "[::1]") && !value.contains('@')
    })
}

fn permitted_headers(headers: &HeaderMap, mutation: bool) -> bool {
    let host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok());
    let valid_host = host.is_some_and(permitted_authority);
    let valid_origin = match headers.get(header::ORIGIN) {
        Some(value) => value
            .to_str()
            .ok()
            .and_then(|value| value.strip_prefix("http://"))
            .is_some_and(|origin| host == Some(origin)),
        None => true,
    };
    let valid_site = match headers.get("sec-fetch-site") {
        Some(value) => value
            .to_str()
            .ok()
            .is_some_and(|value| matches!(value, "same-origin" | "same-site" | "none")),
        None => true,
    };
    valid_host && (!mutation || (valid_origin && valid_site))
}

async fn get_workspace(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, ApiError> {
    if !permitted_headers(&headers, false) {
        return Err(ApiError {
            status: StatusCode::FORBIDDEN,
            message: "허용되지 않은 호스트",
        });
    }
    let workspace = state.workspace.lock().map_err(|_| ApiError::internal())?;
    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(workspace.workspace.clone()),
    ))
}

async fn get_archive(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, ApiError> {
    if !permitted_headers(&headers, false) {
        return Err(ApiError {
            status: StatusCode::FORBIDDEN,
            message: "허용되지 않은 호스트",
        });
    }
    let snapshot = state.workspace.lock().map_err(|_| ApiError::internal())?;
    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(snapshot.archive()),
    ))
}

fn catalog_error(message: &'static str) -> ApiError {
    if message == catalog::STALE {
        ApiError {
            status: StatusCode::CONFLICT,
            message,
        }
    } else {
        ApiError::invalid(message)
    }
}

fn check_catalog_origin(headers: &HeaderMap) -> Result<(), ApiError> {
    if !permitted_headers(headers, true) {
        return Err(ApiError {
            status: StatusCode::FORBIDDEN,
            message: "허용되지 않은 요청 출처",
        });
    }
    Ok(())
}

async fn get_catalog(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, ApiError> {
    check_catalog_origin(&headers)?;
    let store = state.catalog.lock().map_err(|_| ApiError::internal())?;
    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(store.read().map_err(catalog_error)?),
    ))
}

#[derive(serde::Deserialize)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
enum CatalogChange {
    Ingest {
        revision: u64,
        records: Vec<catalog::PortalRecord>,
    },
    Attach {
        revision: u64,
        kind: String,
        serial: String,
        pack: catalog::CriteriaPack,
    },
}

async fn change_catalog(
    State(state): State<AppState>,
    headers: HeaderMap,
    payload: Result<Json<CatalogChange>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    check_catalog_origin(&headers)?;
    let Json(change) =
        payload.map_err(|_| ApiError::invalid("법령 자료의 필드와 크기를 확인하세요."))?;
    let mut store = state.catalog.lock().map_err(|_| ApiError::internal())?;
    let catalog = match change {
        CatalogChange::Ingest { revision, records } => store.ingest(revision, records),
        CatalogChange::Attach {
            revision,
            kind,
            serial,
            pack,
        } => store.attach(revision, kind, serial, pack),
    }
    .map_err(catalog_error)?;
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(catalog)))
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Publication {
    revision: u64,
    catalog_revision: u64,
    kind: String,
    serial: String,
    due: String,
}

async fn publish_catalog(
    State(state): State<AppState>,
    headers: HeaderMap,
    payload: Result<Json<Publication>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    check_catalog_origin(&headers)?;
    let Json(req) = payload.map_err(|_| ApiError::invalid("판본과 업무 기한을 확인하세요."))?;
    let store = state.catalog.lock().map_err(|_| ApiError::internal())?;
    let catalog = store.read().map_err(catalog_error)?;
    if catalog.revision != req.catalog_revision {
        return Err(catalog_error(catalog::STALE));
    }
    commit(&state, req.revision, |next| {
        next.publish(&catalog, &req.kind, &req.serial, req.due)
    })
}

async fn apply_action(
    State(state): State<AppState>,
    headers: HeaderMap,
    payload: Result<Json<ActionRequest>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    if !permitted_headers(&headers, true) {
        return Err(ApiError {
            status: StatusCode::FORBIDDEN,
            message: "허용되지 않은 요청 출처",
        });
    }
    let Json(request) = payload.map_err(|_| ApiError::invalid("요청 형식 오류"))?;
    commit(&state, request.revision, |next| next.apply(request.action))
}

fn commit(
    state: &AppState,
    revision: u64,
    apply: impl FnOnce(&mut Snapshot) -> Result<(), &'static str>,
) -> Result<Response, ApiError> {
    let mut workspace = state.workspace.lock().map_err(|_| ApiError::internal())?;
    if workspace.workspace.revision != revision {
        return Err(ApiError {
            status: StatusCode::CONFLICT,
            message: "워크스페이스가 변경되었습니다. 새로고침 후 다시 시도하세요.",
        });
    }
    let mut next = workspace.clone();
    apply(&mut next).map_err(ApiError::invalid)?;
    next.workspace.revision = next
        .workspace
        .revision
        .checked_add(1)
        .ok_or_else(ApiError::internal)?;
    save_atomic(&state.path, &next).map_err(|_| ApiError::internal())?;
    *workspace = next;
    let view = workspace.workspace.clone();
    drop(workspace);
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(view)).into_response())
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct ReportRequest {
    revision: u64,
    service: Option<String>,
}

async fn create_report(
    State(state): State<AppState>,
    headers: HeaderMap,
    payload: Result<Json<ReportRequest>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    if !permitted_headers(&headers, true) {
        return Err(ApiError {
            status: StatusCode::FORBIDDEN,
            message: "허용되지 않은 요청 출처",
        });
    }
    let Json(request) = payload.map_err(|_| ApiError::invalid("요청 형식 오류"))?;
    let workspace = {
        let snapshot = state.workspace.lock().map_err(|_| ApiError::internal())?;
        if snapshot.workspace.revision != request.revision {
            return Err(ApiError {
                status: StatusCode::CONFLICT,
                message: "워크스페이스가 변경되었습니다. 새로고침 후 다시 시도하세요.",
            });
        }
        if request.service.as_ref().is_some_and(|id| {
            !snapshot
                .workspace
                .services
                .iter()
                .any(|service| &service.id == id)
        }) {
            return Err(ApiError::invalid("서비스를 찾을 수 없습니다"));
        }
        snapshot.workspace.clone()
    };
    let output = tokio::task::spawn_blocking(move || {
        domain::report::render(&workspace, request.service.as_deref())
    })
    .await
    .map_err(|_| ApiError::internal())?
    .map_err(|_| ApiError::internal())?;
    Ok((
        [
            (header::CONTENT_TYPE, "text/html; charset=utf-8"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=kguard-report.html",
            ),
            (header::CACHE_CONTROL, "no-store"),
        ],
        output,
    ))
}

fn save_atomic(path: &Path, workspace: &Snapshot) -> io::Result<()> {
    let parent = path
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    fs::create_dir_all(parent)?;
    let unique = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(io::Error::other)?
        .as_nanos();
    let temporary = parent.join(format!(".kguard-{}-{unique}.tmp", std::process::id()));
    let result = (|| {
        let data = serde_json::to_vec(workspace).map_err(io::Error::other)?;
        if data.len() > MAX_SNAPSHOT {
            return Err(io::Error::other("workspace capacity exceeded"));
        }
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&temporary)?;
        file.write_all(&data)?;
        file.sync_all()?;
        fs::rename(&temporary, path)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

fn router(state: AppState, dist: PathBuf) -> Router {
    let assets = ServeDir::new(&dist).not_found_service(ServeFile::new(dist.join("index.html")));
    let mut pages = Router::new();
    for route in [
        "/support",
        "/support/{id}",
        "/benefits",
        "/benefits/{id}",
        "/policy",
        "/policy/{id}",
        "/laws",
        "/laws/{id}",
        "/mentor",
        "/saved",
        "/plans",
        "/search",
    ] {
        pages = pages.route_service(route, ServeFile::new(dist.join("index.html")));
    }
    pages
        .route(
            "/api/catalog",
            get(get_catalog)
                .post(change_catalog)
                .layer(DefaultBodyLimit::max(1024 * 1024)),
        )
        .route("/api/catalog/publish", post(publish_catalog))
        .route("/api/workspace", get(get_workspace))
        .route("/api/archive", get(get_archive))
        .route("/api/action", post(apply_action))
        .route("/api/report", post(create_report))
        .route("/api/{*rest}", get(api_not_found))
        .fallback_service(assets)
        .layer(DefaultBodyLimit::max(128 * 1024))
        .with_state(state)
}

async fn api_not_found() -> ApiError {
    ApiError {
        status: StatusCode::NOT_FOUND,
        message: "API 주소가 없습니다",
    }
}

#[tokio::main]
async fn main() -> io::Result<()> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("project directory");
    let state_path = std::env::var_os("KGUARD_STATE_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|| root.join(".local/workspace.json"));
    let port = std::env::var("KGUARD_PORT")
        .unwrap_or_else(|_| "4178".into())
        .parse::<u16>()
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "KGUARD_PORT 오류"))?;
    let state = AppState::load(state_path, &root.join("data/seed.json"))?;
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    println!("Kguard http://127.0.0.1:{}", listener.local_addr()?.port());
    axum::serve(listener, router(state, root.join("dist"))).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{Body, to_bytes},
        http::Request,
    };
    use serde_json::{Value, json};
    use tower::ServiceExt;

    fn fixture(directory: &Path) -> AppState {
        AppState::load(
            directory.join("state.json"),
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../data/seed.json")
                .as_path(),
        )
        .unwrap()
    }

    fn request(uri: &str, origin: Option<&str>, payload: Option<Value>) -> Request<Body> {
        let mut builder = Request::builder().uri(uri).header("host", "127.0.0.1:4178");
        if let Some(origin) = origin {
            builder = builder.header("origin", origin);
        }
        match payload {
            Some(payload) => builder
                .method("POST")
                .header("content-type", "application/json")
                .body(Body::from(payload.to_string()))
                .unwrap(),
            None => builder.method("GET").body(Body::empty()).unwrap(),
        }
    }

    async fn parse(response: Response) -> Value {
        let body = to_bytes(response.into_body(), 8 * 1024 * 1024)
            .await
            .unwrap();
        serde_json::from_slice(&body).unwrap()
    }

    #[tokio::test]
    async fn mutations_are_versioned_and_persisted_atomically() {
        let directory = tempfile::tempdir().unwrap();
        let state = fixture(directory.path());
        let app = router(state, directory.path().to_owned());
        let seed = parse(
            app.clone()
                .oneshot(request("/api/workspace", None, None))
                .await
                .unwrap(),
        )
        .await;
        let revision = seed["revision"].as_u64().unwrap();
        let payload = json!({"revision":revision,"action":{"type":"service","name":"모의 추가 서비스","team":"legal","tags":["generative"]}});
        let response = app
            .clone()
            .oneshot(request(
                "/api/action",
                Some("http://127.0.0.1:4178"),
                Some(payload.clone()),
            ))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let data = parse(response).await;
        assert_eq!(data["revision"], revision + 1);
        assert_eq!(
            data["services"].as_array().unwrap().len(),
            seed["services"].as_array().unwrap().len() + 1
        );
        assert!(
            data["reviews"].as_array().unwrap().len() > seed["reviews"].as_array().unwrap().len()
        );
        let stale = app
            .clone()
            .oneshot(request("/api/action", None, Some(payload)))
            .await
            .unwrap();
        assert_eq!(stale.status(), StatusCode::CONFLICT);
        let reloaded = fixture(directory.path());
        assert_eq!(
            reloaded.workspace.lock().unwrap().workspace.revision,
            revision + 1
        );
        assert!(directory.path().join("state.json.catalog.sqlite").is_file());
        assert_eq!(fs::read_dir(directory.path()).unwrap().count(), 2);
    }

    #[tokio::test]
    async fn invalid_origin_unknown_fields_and_no_evidence_are_rejected_without_persistence() {
        let directory = tempfile::tempdir().unwrap();
        let state = fixture(directory.path());
        let app = router(state, directory.path().to_owned());
        let seed = parse(
            app.clone()
                .oneshot(request("/api/workspace", None, None))
                .await
                .unwrap(),
        )
        .await;
        let revision = seed["revision"].as_u64().unwrap();
        let review = seed["reviews"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["evidence"].as_array().unwrap().is_empty())
            .unwrap();
        let payload = json!({"revision":revision,"action":{"type":"review","id":review["id"],"team":"legal","due":"2026-12-31","stage":"done"}});
        let cross_origin = app
            .clone()
            .oneshot(request(
                "/api/action",
                Some("http://127.0.0.1:9999"),
                Some(payload.clone()),
            ))
            .await
            .unwrap();
        assert_eq!(cross_origin.status(), StatusCode::FORBIDDEN);
        let host = Request::builder()
            .uri("/api/workspace")
            .header("host", "example.invalid")
            .body(Body::empty())
            .unwrap();
        assert_eq!(
            app.clone().oneshot(host).await.unwrap().status(),
            StatusCode::FORBIDDEN
        );
        let invalid = app
            .clone()
            .oneshot(request("/api/action", None, Some(payload)))
            .await
            .unwrap();
        assert_eq!(invalid.status(), StatusCode::BAD_REQUEST);
        let extra = json!({"revision":revision,"action":{"type":"evidence","id":review["id"],"kind":"record","raw":"sensitive"}});
        let rejected = app
            .clone()
            .oneshot(request("/api/action", None, Some(extra)))
            .await
            .unwrap();
        assert_eq!(rejected.status(), StatusCode::BAD_REQUEST);
        assert!(!directory.path().join("state.json").exists());
    }

    #[tokio::test]
    async fn archive_preserves_old_review_ids_and_evidence_after_version_change() {
        let directory = tempfile::tempdir().unwrap();
        let state = fixture(directory.path());
        let app = router(state, directory.path().to_owned());
        let seed = parse(
            app.clone()
                .oneshot(request("/api/workspace", None, None))
                .await
                .unwrap(),
        )
        .await;
        let initial = parse(
            app.clone()
                .oneshot(request("/api/archive", None, None))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(initial["records"].as_array().unwrap().len(), 0);

        let policy = &seed["policies"][0];
        let doc = policy["event"]["document_id"].as_str().unwrap();
        let mut event = policy["event"].clone();
        let next_version = event["version"].as_u64().unwrap() + 1;
        event["version"] = json!(next_version);
        event["content_ref"] = json!(format!("sample://{doc}/{next_version}"));
        event["content_hash"] = json!("b".repeat(64));
        event["change_type"] = json!("updated");
        let payload = json!({"revision": seed["revision"],"action":{
            "type": "import", "event": event, "topic": policy["topic"],
            "effective": policy["effective"], "summary": policy["summary"],
            "criteria": policy["criteria"]
        }});
        let updated = app
            .clone()
            .oneshot(request("/api/action", None, Some(payload)))
            .await
            .unwrap();
        assert_eq!(updated.status(), StatusCode::OK);
        let current = parse(updated).await;
        let response = app
            .clone()
            .oneshot(request("/api/archive", None, None))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
        let archive = parse(response).await;
        assert_eq!(archive["revision"], current["revision"]);
        let old_reviews: Vec<_> = seed["reviews"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|review| review["document"] == doc)
            .rev()
            .collect();
        let archived = archive["records"].as_array().unwrap();
        assert_eq!(archived.len(), old_reviews.len());
        for (record, old) in archived.iter().zip(old_reviews) {
            assert_eq!(&record["review"], old);
            assert_eq!(record.as_object().unwrap().len(), 2);
            assert!(record["archived_at"].is_string());
            assert!(
                !current["reviews"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|review| review["id"] == old["id"])
            );
        }
        let other_host = Request::builder()
            .uri("/api/archive")
            .header("host", "example.invalid")
            .body(Body::empty())
            .unwrap();
        assert_eq!(
            app.oneshot(other_host).await.unwrap().status(),
            StatusCode::FORBIDDEN
        );
    }

    #[tokio::test]
    async fn report_download_returns_masked_html_and_rejects_wrong_revision() {
        let directory = tempfile::tempdir().unwrap();
        let state = fixture(directory.path());
        let app = router(state, directory.path().to_owned());
        let seed = parse(
            app.clone()
                .oneshot(request("/api/workspace", None, None))
                .await
                .unwrap(),
        )
        .await;
        let revision = seed["revision"].as_u64().unwrap();
        let response = app
            .clone()
            .oneshot(request(
                "/api/report",
                Some("http://127.0.0.1:4178"),
                Some(json!({"revision": revision,"service": "SVC-001"})),
            ))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            response.headers()[header::CONTENT_TYPE],
            "text/html; charset=utf-8"
        );
        assert!(
            response.headers()[header::CONTENT_DISPOSITION]
                .to_str()
                .unwrap()
                .contains("attachment")
        );
        let html = String::from_utf8(
            to_bytes(response.into_body(), 8 * 1024 * 1024)
                .await
                .unwrap()
                .to_vec(),
        )
        .unwrap();
        assert!(html.contains("SVC-001"));
        assert!(!html.contains(seed["services"][0]["name"].as_str().unwrap()));
        for invalid in [
            json!({"revision":revision,"service":"SVC-999999"}),
            json!({"revision":revision,"workspace":{}}),
        ] {
            let rejected = app
                .clone()
                .oneshot(request("/api/report", None, Some(invalid)))
                .await
                .unwrap();
            assert_eq!(rejected.status(), StatusCode::BAD_REQUEST);
            assert!(!rejected.headers().contains_key(header::CONTENT_DISPOSITION));
        }
        let stale = app
            .oneshot(request(
                "/api/report",
                None,
                Some(json!({"revision":revision+1})),
            ))
            .await
            .unwrap();
        assert_eq!(stale.status(), StatusCode::CONFLICT);
    }

    #[tokio::test]
    async fn malformed_workspace_does_not_return_a_partial_report_or_the_rejected_value() {
        let dir = tempfile::tempdir().unwrap();
        let state = fixture(dir.path());
        let mut invalid = serde_json::to_value(&*state.workspace.lock().unwrap()).unwrap();
        invalid["reviews"][0]["id"] = json!("malformed-example");
        *state.workspace.lock().unwrap() = serde_json::from_value(invalid.clone()).unwrap();
        let response = router(state, dir.path().to_owned())
            .oneshot(request(
                "/api/report",
                None,
                Some(json!({"revision":invalid["revision"]})),
            ))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
        assert!(!response.headers().contains_key(header::CONTENT_DISPOSITION));
        assert_eq!(
            parse(response).await,
            json!({"error":"저장 또는 서버 처리 오류"})
        );
    }

    #[tokio::test]
    async fn failed_save_does_not_commit_mutation() {
        let directory = tempfile::tempdir().unwrap();
        let mut state = fixture(directory.path());
        // The selected state path is a directory, so writing the final snapshot fails.
        state.path = Arc::new(directory.path().to_owned());
        let app = router(state, directory.path().to_owned());
        let seed = parse(
            app.clone()
                .oneshot(request("/api/workspace", None, None))
                .await
                .unwrap(),
        )
        .await;
        let payload = json!({"revision":seed["revision"],"action":{"type":"service","name":"모의 신규 서비스","team":"legal","tags":["generative"]}});
        let error = app
            .clone()
            .oneshot(request("/api/action", None, Some(payload)))
            .await
            .unwrap();
        assert_eq!(error.status(), StatusCode::INTERNAL_SERVER_ERROR);
        let unchanged = parse(
            app.oneshot(request("/api/workspace", None, None))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(unchanged, seed);
    }

    #[tokio::test]
    async fn catalog_publish_uses_only_the_stored_pack_and_requires_both_revisions() {
        let dir = tempfile::tempdir().unwrap();
        let app = router(fixture(dir.path()), dir.path().to_owned());
        let before = parse(
            app.clone()
                .oneshot(request("/api/workspace", None, None))
                .await
                .unwrap(),
        )
        .await;
        let db = parse(
            app.clone()
                .oneshot(request("/api/catalog", None, None))
                .await
                .unwrap(),
        )
        .await;
        let current = db["revision"].as_u64().unwrap();
        let revision = before["revision"].as_u64().unwrap();
        let req = json!({"revision":revision,"catalog_revision":current,"kind":"법령","serial":"282791","due":"2027-05-02"});
        for (field, expected) in [
            ("revision", StatusCode::CONFLICT),
            ("catalog_revision", StatusCode::CONFLICT),
            ("criteria", StatusCode::BAD_REQUEST),
        ] {
            let mut tampered = req.clone();
            tampered[field] = json!(0);
            let response = app
                .clone()
                .oneshot(request("/api/catalog/publish", None, Some(tampered)))
                .await
                .unwrap();
            assert_eq!(response.status(), expected);
        }
        let result = app
            .clone()
            .oneshot(request("/api/catalog/publish", None, Some(req.clone())))
            .await
            .unwrap();
        assert_eq!(result.status(), StatusCode::OK);
        let result = parse(result).await;
        let law = result["policies"].as_array().unwrap().last().unwrap();
        assert_eq!(law["event"]["source_id"], "K-REFERENCE");
        assert_eq!(law["event"]["content_ref"], "law:법령:282791");
        assert_eq!(law["effective"], "2026-07-21");
        let rows = result["reviews"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|r| r["document"] == law["event"]["document_id"])
            .collect::<Vec<_>>();
        assert_eq!(rows.len(), 33); // five AI services, two generation-only checks for four services
        assert!(
            rows.iter()
                .all(|r| r["due"] == "2027-05-02" && r["stage"] == "todo")
        );
        let mut duplicate = req;
        duplicate["revision"] = result["revision"].clone();
        let response = app
            .clone()
            .oneshot(request("/api/catalog/publish", None, Some(duplicate)))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let report = app
            .oneshot(request(
                "/api/report",
                None,
                Some(json!({"revision":revision+1})),
            ))
            .await
            .unwrap();
        assert_eq!(report.status(), StatusCode::OK);
        let html = String::from_utf8(
            to_bytes(report.into_body(), 8 * 1024 * 1024)
                .await
                .unwrap()
                .to_vec(),
        )
        .unwrap();
        assert!(html.contains("282791") && html.contains("AIA-3301") && html.contains("미검증"));
        assert!(!html.contains(law["event"]["title"].as_str().unwrap()));
    }

    #[tokio::test]
    async fn public_import_is_separate_from_workspace_and_rejects_unknown_and_future_data() {
        let dir = tempfile::tempdir().unwrap();
        let app = router(fixture(dir.path()), dir.path().to_owned());
        let db = parse(
            app.clone()
                .oneshot(request("/api/catalog", None, None))
                .await
                .unwrap(),
        )
        .await;
        let example = &db["editions"][0];
        let mut row = example["record"].clone();
        row["title"] = json!("검토용 합성 기준");
        row["serial"] = json!("999001");
        row["url"] = json!("https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=999001");
        row["effective"] = json!("9999-12-31");
        let mut raw = row.clone();
        raw["body"] = json!("not accepted");
        let rev = &db["revision"];
        let payload = json!({"revision":rev,"type":"ingest","records":[row]});
        let failed = app
            .clone()
            .oneshot(request(
                "/api/catalog",
                None,
                Some(json!({"revision":rev,"type":"ingest","records":[raw]})),
            ))
            .await
            .unwrap();
        assert_eq!(failed.status(), StatusCode::BAD_REQUEST);
        let denied = app
            .clone()
            .oneshot(request(
                "/api/catalog",
                Some("https://example.invalid"),
                Some(payload.clone()),
            ))
            .await
            .unwrap();
        assert_eq!(denied.status(), StatusCode::FORBIDDEN);
        let result = parse(
            app.clone()
                .oneshot(request("/api/catalog", None, Some(payload)))
                .await
                .unwrap(),
        )
        .await;
        let incoming = result["editions"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["record"]["serial"] == "999001")
            .unwrap();
        assert_eq!(incoming["origin"], "kpick");
        assert!(incoming["pack"].is_null());
        let attach = json!({"type":"attach","revision":result["revision"],"kind":"법령","serial":"999001","pack":example["pack"]});
        let saved = parse(
            app.clone()
                .oneshot(request("/api/catalog", None, Some(attach)))
                .await
                .unwrap(),
        )
        .await;
        let response=app.oneshot(request("/api/catalog/publish",None,Some(json!({"revision":1,"catalog_revision":saved["revision"],"kind":"법령","serial":"999001","due":"2027-01-01"})))).await.unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        assert!(!dir.path().join("state.json").exists());
    }
}
