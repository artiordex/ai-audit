import { sourceReviewMessage, type SourceReview } from './sourceDates'
import './source-review.css'

export function SourceReviewBadge({review}:{review?:SourceReview}) {
  if(!review||review.status==='fresh')return null
  return <span className="source-review-badge" data-review={review.status}>{sourceReviewMessage(review)}</span>
}
