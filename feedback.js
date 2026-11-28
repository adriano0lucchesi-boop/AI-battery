const { getUser } = require('./_auth');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  try {
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: 'unauthorized' });
    if (!process.env.RESEND_API_KEY || !process.env.FEEDBACK_TO) {
      return res.status(503).json({ error: 'feedback_not_configured' });
    }
    const text = String((req.body || {}).text || '').trim();
    const lang = String((req.body || {}).lang || 'en').slice(0, 10);
    if (!text || text.length > 1000) return res.status(400).json({ error: 'invalid_feedback' });
    const esc = value => String(value || '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.FEEDBACK_FROM || 'AI Battery <onboarding@resend.dev>',
        to: [process.env.FEEDBACK_TO],
        reply_to: user.email,
        subject: 'AI Battery: new feedback',
        html: `<p>${esc(text).replace(/\n/g, '<br>')}</p><hr><small>${esc(user.email)} · ${esc(lang)}</small>`
      })
    });
    if (!response.ok) return res.status(502).json({ error: 'feedback_delivery_failed' });
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('feedback endpoint:', error.message);
    return res.status(500).json({ error: 'feedback_unavailable' });
  }
};
