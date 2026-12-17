// GET /api/calendar?t=<secret token> -> the user's application plan as an iCalendar feed.
// Google Calendar and Apple Calendar subscribe to this link and re-fetch it on their own schedule.
// The token is created by POST /api/auth {action: "calendar"}; anyone with the link can read the plan, so it is long and random.
const {db, ensureSchema} = require("./_lib");

const empty = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ApplyPath//Application planner//EN", "X-WR-CALNAME:ApplyPath applications", "END:VCALENDAR", ""].join("\r\n");

module.exports = async (req, res) => {
  try {
    if (req.method !== "GET") { res.statusCode = 405; return res.end(); }
    const t = String(new URL(req.url, "http://x").searchParams.get("t") || "");
    if (!db() || !/^[A-Za-z0-9_-]{32,64}$/.test(t)) { res.statusCode = 404; return res.end("Not found"); }
    await ensureSchema();
    const r = await db().query(`select s.data->'keys'->>'applypath.calendar.v1' as ics from users u
      left join user_state s on s.user_id = u.id where u.calendar_token = $1`, [t]);
    if (!r.rows.length) { res.statusCode = 404; return res.end("Not found"); }
    const ics = String(r.rows[0].ics || "");
    res.setHeader("content-type", "text/calendar; charset=utf-8");
    res.setHeader("content-disposition", 'inline; filename="applypath.ics"');
    res.setHeader("cache-control", "private, max-age=900");
    return res.end(/^BEGIN:VCALENDAR/.test(ics) ? ics : empty);
  } catch (e) {
    console.error(e); res.statusCode = 500; return res.end("Server error");
  }
};
