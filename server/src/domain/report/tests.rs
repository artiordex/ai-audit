use super::*;

const TODAY: &str = "2026-12-26";
const DOC: &str = "DOC-101";

fn seed() -> Workspace {
    serde_json::from_str::<Snapshot>(include_str!("../../../../data/seed.json"))
        .unwrap()
        .workspace
}

// Retain a single applicable criterion and one completed review. The second
// service deliberately has no matching policy. Free text is synthetic.
fn workspace() -> Workspace {
    let mut data = seed();
    data.services.truncate(2);
    data.services[0].name = "hidden-service".into();
    data.services[0].tags = vec![Tag::Generative];
    data.services[1].name = "hidden-other-service".into();
    data.services[1].tags = vec![Tag::Cloud];
    data.policies.truncate(1);
    let policy = &mut data.policies[0];
    policy.event.title = "hidden-title<script>synthetic</script>".into();
    policy.event.organization = "hidden-organization".into();
    policy.summary = "hidden-summary".into();
    policy.criteria.truncate(1);
    policy.criteria[0].article = "hidden-article".into();
    policy.criteria[0].question = "hidden-question".into();
    policy.criteria[0].action = "hidden-action".into();
    data.reviews.truncate(1);
    let review = &mut data.reviews[0];
    review.team = Team::Engineering;
    review.stage = Stage::Done;
    review.due = "2026-12-20".into();
    review.evidence = vec![Evidence {
        id: "EVD-001".into(),
        kind: EvidenceKind::Notice,
        date: "2026-12-19".into(),
    }];
    data.activities.clear();
    data.activities.push(Activity {
        date: "2026-12-20".into(),
        kind: ActivityKind::Review,
        reference: "hidden-activity".into(),
        stage: None,
        version: None,
        evidence: None,
    });
    data
}

fn mixed_workspace() -> Workspace {
    let mut data = workspace();
    data.services[0].tags = vec![Tag::Generative, Tag::Decision, Tag::AiUse];
    data.services[1].tags = vec![Tag::Decision];
    let mut third = data.services[1].clone();
    third.id = "SVC-003".into();
    third.tags = vec![Tag::AiUse];
    data.services.push(third);
    let mut fourth = data.services[1].clone();
    fourth.id = "SVC-004".into();
    fourth.tags = vec![Tag::Cloud];
    data.services.push(fourth);

    for (document, source, reference, kind, url) in [
        (
            "LAW-201",
            "KP-LAW",
            "law:법령:000123456",
            DocumentType::Law,
            "https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=000123456",
        ),
        (
            "LAW-202",
            "K-REFERENCE",
            "law:행정규칙:987654",
            DocumentType::Rule,
            "https://www.law.go.kr/LSW/admRulLsInfoP.do?admRulSeq=987654",
        ),
    ] {
        let mut policy = data.policies[0].clone();
        policy.event.source_id = source.into();
        policy.event.document_id = document.into();
        policy.event.content_ref = reference.into();
        policy.event.document_type = kind;
        policy.event.title = "hidden-public-title".into();
        policy.event.source_url = url.into();
        policy.event.promulgation_number = "제123호".into();
        policy.event.content_hash.clear();
        policy.event.version = 1;
        policy.event.change_type = ChangeType::Created;
        policy.previous.clear();
        policy.history.clear();
        policy.criteria[0].tag = Tag::AiUse;
        data.policies.push(policy);

        for service in ["SVC-001", "SVC-002", "SVC-003"] {
            let mut review = data.reviews[0].clone();
            review.id = format!("REV-{:03}", data.reviews.len() + 1);
            review.service = service.into();
            review.document = document.into();
            review.version = 1;
            review.stage = Stage::Doing;
            review.evidence.clear();
            data.reviews.push(review);
        }
    }
    data
}

fn render(data: &Workspace, service: Option<&str>) -> String {
    render_at(data, service, TODAY).expect("valid synthetic report")
}

fn assert_rejected(change: impl FnOnce(&mut Workspace)) {
    let mut data = workspace();
    change(&mut data);
    assert!(render_at(&data, None, TODAY).is_err());
}

#[test]
fn traceability_and_completion_for_valid_sample() {
    let result = render(&workspace(), None);
    for expected in [
        "SVC-001",
        DOC,
        "AIT-01",
        "REV-001",
        "EVD-001",
        "개발",
        "업무 완료",
        "2027-01-02",
        "2026-12-26",
        "미검증",
        "업무 완료율 100%",
    ] {
        assert!(result.contains(expected), "expected report field missing");
    }
    assert!(result.starts_with("<!doctype html>"));
}

#[test]
fn free_text_never_appears_in_report() {
    let result = render(&workspace(), None);
    for excluded in [
        "hidden-",
        "https://example.invalid",
        "<script>",
        "&lt;script",
        "synthetic</script>",
        "AI 투명성 고지 가이드라인",
    ] {
        assert!(!result.contains(excluded), "source text leaked");
    }
}

#[test]
fn scoped_report_excludes_other_entities_and_unconnected_policies() {
    let data = workspace();
    let result = render(&data, Some("SVC-001"));
    assert!(result.contains("SVC-001"));
    assert!(!result.contains("SVC-002"));
    let result = render(&data, Some("SVC-002"));
    assert!(result.contains("SVC-002"));
    for excluded in ["SVC-001", DOC, "REV-001", "EVD-001"] {
        assert!(!result.contains(excluded));
    }
    assert!(render_at(&data, Some("SVC-999"), TODAY).is_err());
    assert!(render_at(&data, Some("invalid-id"), TODAY).is_err());
}

#[test]
fn empty_workspace_has_zero_completion() {
    let mut data = workspace();
    data.services.clear();
    data.reviews.clear();
    data.policies.clear();
    let result = render(&data, None);
    assert!(result.contains("등록된 서비스가 없습니다."));
    assert!(result.contains("업무 완료율 0%"));
}

#[test]
fn invalid_ids_dates_and_missing_evidence_are_rejected() {
    assert_rejected(|data| data.reviews[0].document = "DOC-123456789".into());
    assert_rejected(|data| data.reviews[0].criterion = "AIT-01 </td>".into());
    assert_rejected(|data| data.reviews[0].id = "REV-INVALID".into());
    assert_rejected(|data| data.reviews[0].due = "2026-02-30".into());
    assert_rejected(|data| data.reviews[0].version += 1);
    assert_rejected(|data| data.reviews[0].evidence.clear());
    assert_rejected(|data| data.reviews[0].evidence[0].id = "EVD-invalid".into());
    assert_rejected(|data| data.reviews[0].evidence[0].date = "0000-01-01".into());
    assert_rejected(|data| data.policies[0].effective = "2026-13-01".into());
    assert_rejected(|data| data.policies[0].event.published_at = "2026-02-30".into());
    assert_rejected(|data| data.policies[0].event.version = 0);
    assert_rejected(|data| data.policies[0].criteria[0].id = "AIT-INVALID".into());
    assert_rejected(|data| data.services[0].id = "SVC-invalid".into());
    assert!(render_at(&workspace(), None, "2026-02-30").is_err());
}

#[test]
fn duplicate_missing_and_incompatible_relations_are_rejected_even_out_of_scope() {
    assert_rejected(|data| data.reviews.push(data.reviews[0].clone()));
    assert_rejected(|data| data.reviews.clear());
    assert_rejected(|data| data.reviews[0].service = "SVC-002".into());
    assert_rejected(|data| data.policies.push(data.policies[0].clone()));
    assert_rejected(|data| data.services.push(data.services[0].clone()));
    assert_rejected(|data| data.services[0].tags.push(Tag::Generative));
    assert_rejected(|data| {
        let mut other = data.reviews[0].evidence[0].clone();
        other.date = "2026-12-21".into();
        data.reviews[0].evidence.push(other);
    });
    assert_rejected(|data| data.policies[0].event.change_type = ChangeType::Deleted);
    assert_rejected(|data| data.policies[0].event.source_id = "UNKNOWN".into());

    let mut data = mixed_workspace();
    let original = data.reviews[2].clone();
    data.reviews[2].id = data.reviews[3].id.clone();
    assert!(render_at(&data, Some("SVC-004"), TODAY).is_err());
    data.reviews[2] = original;
    data.reviews[2].service = "SVC-001".into();
    assert!(render_at(&data, Some("SVC-004"), TODAY).is_err());
}

#[test]
fn malformed_enums_and_unexpected_raw_fields_fail_deserialization() {
    for (field, value) in [("stage", "invalid-stage"), ("team", "invalid-team")] {
        let mut raw = serde_json::to_value(workspace()).unwrap();
        raw["reviews"][0][field] = value.into();
        assert!(serde_json::from_value::<Workspace>(raw).is_err());
    }
    let mut raw = serde_json::to_value(workspace()).unwrap();
    raw["reviews"][0]["evidence"][0]["kind"] = "invalid-kind".into();
    assert!(serde_json::from_value::<Workspace>(raw).is_err());
    let mut raw = serde_json::to_value(workspace()).unwrap();
    raw["reviews"][0]["evidence"][0]["raw"] = "hidden-raw".into();
    assert!(serde_json::from_value::<Workspace>(raw).is_err());
}

#[test]
fn public_and_synthetic_sources_keep_only_safe_source_identifiers() {
    let result = render(&mixed_workspace(), None);
    for expected in [
        "합성·공개 자료",
        "KP-SAMPLE",
        "합성 출처",
        "KP-LAW",
        "Kpick 수집 자료",
        "K-REFERENCE",
        "공개 자료 참조",
        "LAW-201",
        "LAW-202",
        "법령 · 일련번호 000123456",
        "행정규칙 · 일련번호 987654",
        "SVC-003",
        "미검증",
    ] {
        assert!(result.contains(expected), "expected source field missing");
    }
    for excluded in [
        "hidden-",
        "https://example.invalid",
        "https://www.law.go.kr",
        "제123호",
    ] {
        assert!(!result.contains(excluded), "source text leaked");
    }
    assert_eq!(result.matches(">미검증<").count(), 10);
    let result = render(&mixed_workspace(), Some("SVC-002"));
    assert!(result.contains("공개 자료 · 내부 검토용"));
    assert!(!result.contains("합성·공개 자료"));
    assert!(!result.contains("KP-SAMPLE"));
}

#[test]
fn invalid_public_references_and_source_document_pairs_fail() {
    let mut cases = vec![
        ("KP-LAW", "DOC-201", "law:법령:000123456".to_string()),
        ("KP-SAMPLE", "LAW-201", "law:법령:000123456".to_string()),
        ("K-REFERENCE", "LAW-201", "law:법령:0000".to_string()),
        (
            "K-REFERENCE",
            "LAW-201",
            "law:법령:123456<hidden>".to_string(),
        ),
        ("KP-LAW", "LAW-201", "law:법령:123456:extra".to_string()),
        ("KP-LAW", "LAW-201", "law:private:123456".to_string()),
    ];
    cases.push(("KP-LAW", "LAW-201", format!("law:법령:{}", "9".repeat(33))));
    for (source, document, reference) in cases {
        let mut data = mixed_workspace();
        data.policies[1].event.source_id = source.into();
        data.policies[1].event.document_id = document.into();
        data.policies[1].event.content_ref = reference;
        for review in &mut data.reviews {
            if review.document == "LAW-201" {
                review.document = document.into();
            }
        }
        assert!(render_at(&data, None, TODAY).is_err());
    }
}

#[test]
fn ai_use_union_matches_each_applicable_service_once() {
    let data = mixed_workspace();
    let result = render(&data, None);
    assert_eq!(result.matches("stage stage-doing").count(), 6);
    let mut data = mixed_workspace();
    data.reviews[1].service = "SVC-004".into();
    assert!(render_at(&data, None, TODAY).is_err());
    let mut data = mixed_workspace();
    data.reviews[0].service = "SVC-003".into();
    assert!(render_at(&data, None, TODAY).is_err());
}

#[test]
fn overdue_pending_work_has_evidence_guidance() {
    let mut data = workspace();
    data.reviews[0].stage = Stage::Todo;
    data.reviews[0].evidence.clear();
    let result = render(&data, None);
    assert!(result.contains("기한 경과"));
    assert!(result.contains("증적 없음"));
    assert!(result.contains("필요한 증적 확인"));
    data.reviews[0].due = TODAY.into();
    assert!(!render(&data, None).contains("기한 경과"));
}
