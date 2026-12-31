use super::{EvidenceKind, LIMIT, Priority, Report, ReportPolicy, ReportRow, Stage, Team, Topic};
use std::fmt::{self, Write};

/// Keep even partially formatted documents within the output size limit.
struct Html(String);

impl Write for Html {
    fn write_str(&mut self, value: &str) -> fmt::Result {
        if value.len() > LIMIT - self.0.len() {
            return Err(fmt::Error);
        }
        self.0.push_str(value);
        Ok(())
    }
}

struct Escaped<'a>(&'a str);

impl fmt::Display for Escaped<'_> {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        for character in self.0.chars() {
            match character {
                '&' => formatter.write_str("&amp;")?,
                '<' => formatter.write_str("&lt;")?,
                '>' => formatter.write_str("&gt;")?,
                '"' => formatter.write_str("&quot;")?,
                '\'' => formatter.write_str("&#x27;")?,
                _ => formatter.write_char(character)?,
            }
        }
        Ok(())
    }
}

fn number(value: usize) -> String {
    let digits = value.to_string();
    let mut result = String::with_capacity(digits.len() + digits.len() / 3);
    for (index, digit) in digits.chars().enumerate() {
        if index != 0 && (digits.len() - index).is_multiple_of(3) {
            result.push(',');
        }
        result.push(digit);
    }
    result
}

fn topic_label(topic: Topic) -> &'static str {
    match topic {
        Topic::Ai => "AI 거버넌스",
        Topic::Privacy => "개인정보보호",
        Topic::Security => "정보보안",
        Topic::Public => "공공 정책",
    }
}

fn team_label(team: Team) -> &'static str {
    match team {
        Team::Product => "서비스 기획",
        Team::Engineering => "개발",
        Team::Security => "정보보호",
        Team::Legal => "법무",
        Team::Operations => "운영",
    }
}

fn stage_label(stage: Stage) -> (&'static str, &'static str) {
    match stage {
        Stage::Todo => ("todo", "대기"),
        Stage::Doing => ("doing", "진행 중"),
        Stage::Done => ("done", "업무 완료"),
    }
}

fn evidence_label(kind: EvidenceKind) -> &'static str {
    match kind {
        EvidenceKind::Notice => "고지",
        EvidenceKind::Procedure => "절차",
        EvidenceKind::Record => "기록",
        EvidenceKind::Assessment => "평가",
    }
}

fn priority_label(priority: Priority) -> (&'static str, &'static str) {
    match priority {
        Priority::High => (" flag-high", "높음"),
        Priority::Medium => ("", "보통"),
        Priority::Low => ("", "낮음"),
    }
}

fn source_label(source: &str) -> Result<&'static str, fmt::Error> {
    match source {
        "KP-SAMPLE" => Ok("합성 출처"),
        "KP-LAW" => Ok("Kpick 수집 자료"),
        "K-REFERENCE" => Ok("공개 자료 참조"),
        _ => Err(fmt::Error),
    }
}

fn metric(html: &mut Html, label: &str, value: usize) -> fmt::Result {
    write!(
        html,
        r#"<div class="metric"><span>{}</span><strong>{}</strong></div>"#,
        Escaped(label),
        number(value)
    )
}

fn policy_row(html: &mut Html, document: &str, policy: &ReportPolicy<'_>) -> fmt::Result {
    write!(
        html,
        r#"
        <tr>
          <td><strong>{}</strong><span class="sub">판본 {}</span></td>
          <td>{}</td>
          <td><strong>{}</strong><span class="sub">{}</span>"#,
        Escaped(document),
        policy.version,
        topic_label(policy.topic),
        Escaped(policy.source),
        source_label(policy.source)?
    )?;
    if let Some((kind, serial)) = policy.public_ref {
        write!(
            html,
            r#"<span class="sub">{} · 일련번호 {}</span>"#,
            Escaped(kind),
            Escaped(serial)
        )?;
    }
    write!(
        html,
        r#"</td>
          <td>{}</td>
          <td>{}</td>
          <td><span class="flag">미검증</span></td>
        </tr>"#,
        Escaped(policy.published),
        Escaped(policy.effective)
    )
}

fn policy_table(html: &mut Html, report: &Report<'_>) -> fmt::Result {
    if report.policies.is_empty() {
        return html
            .write_str(r#"<p class="empty">선택한 범위에 연결된 정책 후보가 없습니다.</p>"#);
    }
    html.write_str(
        r#"
    <p class="summary-line">표의 게시일·시행일과 외부 일련번호는 등록된 자료의 메타데이터입니다. 원문과 적용 여부를 확인해야 합니다.</p>
    <div class="table-scroll"><table>
      <thead><tr><th style="width:18%">문서 ID</th><th style="width:16%">분류</th>
      <th style="width:21%">출처 ID</th><th style="width:15%">게시일</th>
      <th style="width:15%">시행 예정일</th><th>출처 확인</th></tr></thead>
      <tbody>"#,
    )?;
    for (document, policy) in &report.policies {
        policy_row(html, document, policy)?;
    }
    html.write_str("</tbody></table></div>")
}

fn recommendation(review: &ReportRow<'_>) -> &'static str {
    if review.evidence.is_empty() {
        "필요한 증적 확인"
    } else if review.stage == Stage::Done {
        "공식 기준·적용성 검토"
    } else {
        "증적과 기준 대조"
    }
}

fn review_row(html: &mut Html, review: &ReportRow<'_>, today: &str) -> fmt::Result {
    let (priority_class, priority) = priority_label(review.priority);
    let (stage_class, stage) = stage_label(review.stage);
    let due_note = if review.stage != Stage::Done && review.due < today {
        r#"<span class="sub">기한 경과</span>"#
    } else {
        ""
    };
    write!(
        html,
        r#"
        <tr>
          <td><strong>{}</strong>
            <span class="sub">{} v{}</span>
            <strong>{}</strong></td>
          <td><span class="flag{}">{}</span></td>
          <td>{}<span class="sub">{}</span>{}</td>
          <td><span class="stage stage-{}">{}</span></td>
          <td>"#,
        Escaped(review.id),
        Escaped(review.document),
        review.version,
        Escaped(review.criterion),
        priority_class,
        priority,
        team_label(review.team),
        Escaped(review.due),
        due_note,
        stage_class,
        stage
    )?;
    if review.evidence.is_empty() {
        html.write_str(r#"<span class="sub">증적 없음</span>"#)?;
    }
    for evidence in &review.evidence {
        write!(
            html,
            r#"<div class="evidence-item"><strong>{}</strong><span class="sub">{} · {}</span></div>"#,
            Escaped(evidence.id),
            evidence_label(evidence.kind),
            Escaped(evidence.date)
        )?;
    }
    write!(
        html,
        r#"</td>
          <td><span class="flag">미검증</span><span class="sub">{}</span></td>
        </tr>"#,
        recommendation(review)
    )
}

fn review_table(
    html: &mut Html,
    service: &str,
    reviews: &[ReportRow<'_>],
    today: &str,
) -> fmt::Result {
    if reviews.is_empty() {
        return html.write_str(r#"<p class="empty">이 서비스에 연결된 검토 후보가 없습니다.</p>"#);
    }
    write!(
        html,
        r#"
    <div class="table-scroll"><table>
      <thead><tr><th style="width:19%">검토 / 기준 ID<span class="sub">{}</span></th><th style="width:10%">우선순위</th>
      <th style="width:19%">담당 / 대응 기한</th><th style="width:13%">업무 상태</th>
      <th style="width:20%">증적 ID / 유형</th><th>판정 / 다음 조치</th></tr></thead>
      <tbody>"#,
        Escaped(service)
    )?;
    for review in reviews {
        review_row(html, review, today)?;
    }
    html.write_str("</tbody></table></div>")
}

fn percentage(count: usize, total: usize) -> f64 {
    if total == 0 {
        0.0
    } else {
        count as f64 / total as f64 * 100.0
    }
}

fn document(html: &mut Html, report: &Report<'_>, today: &str) -> fmt::Result {
    let mut counts = [0usize; 3];
    let mut evidence_count = 0usize;
    for reviews in report.services.values() {
        for review in reviews {
            let index = match review.stage {
                Stage::Todo => 0,
                Stage::Doing => 1,
                Stage::Done => 2,
            };
            counts[index] += 1;
            evidence_count += review.evidence.len();
        }
    }
    let total: usize = counts.iter().sum();
    let scope = report.scope.unwrap_or("전체 서비스");
    let has_sample = report
        .policies
        .values()
        .any(|policy| policy.source == "KP-SAMPLE");
    let has_public = report
        .policies
        .values()
        .any(|policy| policy.source != "KP-SAMPLE");
    let stamp = match (has_sample, has_public) {
        (true, true) => "합성·공개 자료",
        (true, false) => "합성 데이터",
        (false, true) => "공개 자료",
        (false, false) => "등록 자료 없음",
    };

    write!(
        html,
        r#"<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kguard 컴플라이언스 검토 보고서</title><style>
{}</style></head>
<body><main>
<header>
  <div class="header-top">
    <div class="brand"><span class="brand-mark" aria-hidden="true">✓</span>Kguard</div>
    <span class="stamp">{} · 내부 검토용</span>
  </div>
  <h1>컴플라이언스 검토 보고서</h1>
  <div class="meta">
    <span>작성일 {} (KST)</span><span>검토 범위 {}</span>
    <span>데이터 리비전 {}</span>
  </div>
</header>
<p class="notice">등록된 정책 메타데이터와 검토 상태로 작성한 사전 검토 자료입니다. 공식 출처, 조문, 판본, 시행일과 적용 여부는 담당자가 검증해야 합니다. 모든 법적 판단은 미검증으로 표시합니다. 업무 완료와 근거 등록은 대응 진행 상황을 나타냅니다.</p>
<section>
  <h2>검토 요약</h2>
  <div class="metrics">"#,
        include_str!("print.css"),
        stamp,
        Escaped(today),
        Escaped(scope),
        report.revision
    )?;
    metric(html, "서비스 범위", report.services.len())?;
    metric(html, "검토 후보", total)?;
    metric(html, "연결 증적", evidence_count)?;
    metric(html, "미검증 판정", total)?;

    html.write_str(r#"</div><div class="work-flow"><div class="legend">"#)?;
    let stages = [Stage::Todo, Stage::Doing, Stage::Done];
    for (stage, count) in stages.into_iter().zip(counts) {
        let (class, label) = stage_label(stage);
        write!(
            html,
            r#"<span><i class="dot {}-color"></i>{} <b>{}</b></span>"#,
            class,
            label,
            number(count)
        )?;
    }
    write!(
        html,
        r#"</div><span class="eyebrow">업무 완료율 {:.0}%</span><div class="meter" role="presentation">"#,
        percentage(counts[2], total)
    )?;
    if total != 0 {
        for (stage, count) in stages.into_iter().zip(counts) {
            let (class, _) = stage_label(stage);
            write!(
                html,
                r#"<span class="{}-color" style="width:{:.4}%"></span>"#,
                class,
                percentage(count, total)
            )?;
        }
    }
    html.write_str("</div></div></section><section><h2>연결된 정책 후보</h2>")?;
    policy_table(html, report)?;
    html.write_str(
        r#"</section>
<section>
  <h2>서비스별 검토 및 증적 추적</h2>
  <p class="summary-line">검토 ID, 정책 문서 ID, 기준 ID 및 증적 ID를 통해 추가 확인 대상의 이력을 찾을 수 있습니다.</p>"#,
    )?;
    if report.services.is_empty() {
        html.write_str(r#"<p class="empty">등록된 서비스가 없습니다.</p>"#)?;
    }
    for (service, reviews) in &report.services {
        write!(
            html,
            r#"<section><h3>{} <span class="sub" style="display:inline">· 검토 후보 {}건</span></h3>"#,
            Escaped(service),
            number(reviews.len())
        )?;
        review_table(html, service, reviews, today)?;
        html.write_str("</section>")?;
    }
    html.write_str(
        r#"</section>
<footer>마스킹된 증적 메타데이터와 검토 상태만 포함한 사전 검토 보고서입니다. 원본 자료는 허가된 검토 환경에서 확인해야 합니다.</footer>
</main></body></html>"#,
    )
}

pub(super) fn render(report: &Report<'_>, today: &str) -> Result<String, ()> {
    let mut html = Html(String::new());
    document(&mut html, report, today).map_err(|_| ())?;
    Ok(html.0)
}
