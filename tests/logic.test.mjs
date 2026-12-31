import test from 'node:test'
import assert from 'node:assert/strict'
import { activitySeries, byDue, completion, daysLeft, matches, related, reviewMatch, serviceMatch } from '../src/logic.ts'
import sample from '../data/seed.json' with {type:'json'}

test('each review maps to the active policy version and a matching service characteristic', () => {
  const pairs = sample.services.flatMap(s => sample.policies.flatMap(p => serviceMatch(s,p).map(c =>
    [s.id,p.event.document_id,c.id,p.event.version].join('/'))))
  assert.deepEqual(sample.reviews.map(r => [r.service,r.document,r.criterion,r.version].join('/')).sort(),pairs.sort())
  for (const review of sample.reviews) {
    const {service, criterion} = related(sample, review)
    assert.ok(service.tags.includes(criterion.tag))
  }
  assert.equal(completion(sample.reviews),46)
  assert.equal(completion([]),0)
})

test('search and due ordering work across policy, service and masked references', () => {
  assert.ok(matches('AI투명성', 'AI 투명성 고지'))
  const review = sample.reviews.find(r => r.evidence.length)
  assert.ok(reviewMatch(sample,review,review.evidence[0].id.toLowerCase()))
  const ordered = [...sample.reviews].sort(byDue)
  assert.equal(ordered.at(-1).stage,'done')
  assert.equal(daysLeft('2027-01-02','2026-12-26'),7)
})

test('chart buckets include exact interval boundaries and exclude future activities', () => {
  const events = [
    {date:'2026-12-27',kind:'review'}, {date:'2026-12-26',kind:'review'},
    {date:'2026-12-20',kind:'review'}, {date:'2026-12-19',kind:'evidence'},
    {date:'2026-12-19',kind:'service'}, {date:'2026-12-12',kind:'review'},
  ]
  const weekly = activitySeries(events,56,'2026-12-26')
  assert.deepEqual(weekly.at(-1), {date:'2026-12-26',review:2,evidence:0})
  assert.deepEqual(weekly.at(-2), {date:'2026-12-19',review:0,evidence:1})
  const daily = activitySeries(events,14,'2026-12-26')
  assert.equal(daily.reduce((sum,p) => sum+p.review,0),2)
})
