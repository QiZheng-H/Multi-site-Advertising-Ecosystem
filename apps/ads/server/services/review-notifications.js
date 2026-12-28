/**
 * Deliver final review decisions back to the ecommerce system.
 *
 * The review itself is the authority and must never be rolled back because a
 * callback endpoint is temporarily unavailable. This small outbox therefore
 * runs after the review transaction and retries failed deliveries.
 */
export function createReviewNotificationService({ db, config, now = () => new Date() }) {
  let delivering = false;

  function targetBaseUrl() {
    const member = db
      .prepare("SELECT base_url FROM members WHERE id = 'taobaobao'")
      .get();
    return member?.base_url ? String(member.base_url).replace(/\/+$/, '') : '';
  }

  function enqueue(campaign) {
    if (!campaign?.id || !campaign?.reviewRevision || !campaign?.reviewStatus) {
      throw new Error('无效的广告审核回调数据');
    }
    const nowIso = now().toISOString();
    const payload = JSON.stringify({
      eventId: `review-${campaign.id}-${campaign.reviewRevision}`,
      campaign,
    });
    db.prepare(
      `INSERT OR IGNORE INTO campaign_review_callbacks
        (campaign_id, review_revision, payload_json, status, attempts, next_attempt_at, created_at)
       VALUES (?, ?, ?, 'PENDING', 0, ?, ?)`,
    ).run(campaign.id, campaign.reviewRevision, payload, nowIso, nowIso);
  }

  async function markDelivered(row, nowIso) {
    db.prepare(
      `UPDATE campaign_review_callbacks
       SET status = 'DELIVERED', attempts = attempts + 1, last_error = NULL, delivered_at = ?
       WHERE id = ?`,
    ).run(nowIso, row.id);
  }

  async function markFailed(row, message, nowIso) {
    const attempts = row.attempts + 1;
    const retryMs = Number(config.reviewCallbackRetryMs) || 5000;
    const delay = Math.min(retryMs * 2 ** Math.min(attempts - 1, 5), 5 * 60 * 1000);
    const nextAttempt = new Date(now().getTime() + delay).toISOString();
    db.prepare(
      `UPDATE campaign_review_callbacks
       SET status = 'FAILED', attempts = ?, last_error = ?, next_attempt_at = ?
       WHERE id = ?`,
    ).run(attempts, message.slice(0, 500), nextAttempt, row.id);
  }

  async function deliverPending({ limit = 20, campaignId = null } = {}) {
    if (delivering) return { delivered: 0, failed: 0, skipped: true };
    delivering = true;
    let delivered = 0;
    let failed = 0;
    try {
      const nowIso = now().toISOString();
      const baseUrl = targetBaseUrl();
      const params = [nowIso];
      let where = "status IN ('PENDING', 'FAILED') AND next_attempt_at <= ?";
      if (campaignId !== null) {
        where += ' AND campaign_id = ?';
        params.push(Number(campaignId));
      }
      const rows = db
        .prepare(
          `SELECT * FROM campaign_review_callbacks
           WHERE ${where}
           ORDER BY id ASC LIMIT ?`,
        )
        .all(...params, Math.max(1, Math.min(100, Number(limit) || 20)));

      for (const row of rows) {
        if (!baseUrl) {
          await markFailed(row, '淘宝宝回调地址尚未配置', nowIso);
          failed += 1;
          continue;
        }
        let errorText = '';
        try {
          const response = await fetch(`${baseUrl}/api/internal/ad-review-events`, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              'X-Review-Callback-Key': config.reviewCallbackSecret,
            },
            body: row.payload_json,
            signal: AbortSignal.timeout(Number(config.reviewCallbackTimeoutMs) || 2000),
          });
          if (!response.ok) {
            const text = await response.text();
            errorText = `淘宝宝回调接口返回 ${response.status}: ${text.slice(0, 200)}`;
          }
        } catch (error) {
          errorText = `无法连接淘宝宝回调接口: ${error?.message || '网络错误'}`;
        }
        if (errorText) {
          await markFailed(row, errorText, now().toISOString());
          failed += 1;
        } else {
          await markDelivered(row, now().toISOString());
          delivered += 1;
        }
      }
      return { delivered, failed };
    } finally {
      delivering = false;
    }
  }

  function getStats() {
    const rows = db
      .prepare("SELECT status, COUNT(*) AS c FROM campaign_review_callbacks GROUP BY status")
      .all();
    return Object.fromEntries(rows.map((row) => [row.status, Number(row.c)]));
  }

  return { enqueue, deliverPending, getStats };
}
