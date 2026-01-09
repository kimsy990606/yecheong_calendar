require('dotenv').config();

const express = require('express');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { parse: csvParse } = require('csv-parse/sync');
const XLSX = require('xlsx');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const port = process.env.PORT || 3000;

// --- Supabase client (server-side) ---
// NOTE: If RLS is enabled and you need admin actions (delete/add), use the SERVICE ROLE key in SUPABASE_KEY.
// Do NOT expose this key to the browser. This file runs on the server only.
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_KEY) {
  console.warn('⚠️  Missing SUPABASE_URL or SUPABASE_KEY. Set them in .env');
}
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);

// --- Optional admin protection (no user system needed) ---
// If ADMIN_PASSWORD is set, all /admin routes require HTTP Basic auth.
// Username is "admin" (fixed), password is ADMIN_PASSWORD.
// Leave ADMIN_PASSWORD empty to keep current behavior.
function adminAuthMiddleware(req, res, next) {
  const required = (process.env.ADMIN_PASSWORD || '').toString();
  if (!required) return next();

  const header = req.headers.authorization || '';
  const [type, token] = header.split(' ');
  if (type !== 'Basic' || !token) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Admin"');
    return res.status(401).send('Unauthorized');
  }

  try {
    const decoded = Buffer.from(token, 'base64').toString('utf8');
    const [user, pass] = decoded.split(':');
    if (user === 'admin' && pass === required) return next();
  } catch (_) {
    // fallthrough
  }
  res.setHeader('WWW-Authenticate', 'Basic realm="Admin"');
  return res.status(401).send('Unauthorized');
}

// Apply middleware to /admin routes only
app.use('/admin', adminAuthMiddleware);

// --- Express setup ---
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// File upload (CSV/XLSX)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8MB
});

// Health check
app.get('/healthz', (req, res) => res.status(200).send('ok'));

/**
 * Utils
 */
function normalizeDate(d) {
  // Accepts yyyy-mm-dd or ISO strings.
  // If the input is already yyyy-mm-dd (HTML date input), keep it as-is.
  // This avoids timezone surprises when the column is a DATE.
  if (!d) return null;
  const s = String(d).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dt = new Date(s);
  return isNaN(dt.getTime()) ? s : dt.toISOString();
}

function toBool(v) {
  if (typeof v === 'boolean') return v;
  const s = String(v || '').toLowerCase().trim();
  return s === '1' || s === 'true' || s === 'on' || s === 'yes' || s === 'y';
}

// 예사랑 입력의 띄어쓰기/대소문자/특수문자 차이를 줄이기 위한 정규화 키
// - 공백 제거
// - 소문자
// - (한글/영문/숫자)만 남김
function normalizeYesarang(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^0-9a-z가-힣]/g, '');
}

function normalizePhone(s) {
  const digits = String(s || '').replace(/\D/g, '');
  // Most KR mobile numbers are 10~11 digits (010xxxxxxxx etc.)
  return digits;
}

function extractPayCodesFromAnyText(text) {
  if (!text) return [];
  // Default pay code format: one letter + 3 digits, ex) A173
  // Allow optional spaces/hyphens between letter and digits.
  const s = String(text);
  const matches = s.match(/([A-Za-z])\s*[-_ ]?\s*(\d{3})/g) || [];
  return matches
    .map(m => m.replace(/[^A-Za-z0-9]/g, ''))
    .map(m => m.toUpperCase())
    .filter(Boolean);
}

async function generateUniquePayCode(event_id) {
  // Try random codes; if collisions happen, retry.
  for (let i = 0; i < 20; i++) {
    const letter = String.fromCharCode(65 + crypto.randomInt(0, 26));
    const digits = crypto.randomInt(0, 1000).toString().padStart(3, '0');
    const code = `${letter}${digits}`;
    const { data, error } = await supabase
      .from('registrations')
      .select('id')
      .eq('event_id', event_id)
      .eq('pay_code', code)
      .limit(1);
    if (error) continue;
    if (!data || data.length === 0) return code;
  }
  // Fallback (very low chance to be needed)
  return `Z${Date.now().toString().slice(-3)}`;
}

function parseTransactionsFileToCodes(file) {
  // Returns a Set of pay codes found in the file.
  const codes = new Set();
  if (!file || !file.buffer) return codes;

  const originalName = String(file.originalname || '');
  const ext = path.extname(originalName).toLowerCase();

  try {
    if (ext === '.xlsx' || ext === '.xls') {
      const wb = XLSX.read(file.buffer, { type: 'buffer' });
      const sheetName = wb.SheetNames[0];
      const ws = wb.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false });
      for (const row of rows) {
        for (const cell of row) {
          for (const c of extractPayCodesFromAnyText(cell)) codes.add(c);
        }
      }
      return codes;
    }

    // Default: CSV
    const text = file.buffer.toString('utf8');
    const records = csvParse(text, { relax_column_count: true, skip_empty_lines: true });
    for (const row of records) {
      for (const cell of row) {
        for (const c of extractPayCodesFromAnyText(cell)) codes.add(c);
      }
    }
  } catch (e) {
    // As a last resort, scan raw buffer as text.
    try {
      const raw = file.buffer.toString('utf8');
      for (const c of extractPayCodesFromAnyText(raw)) codes.add(c);
    } catch (_) {
      // ignore
    }
  }
  return codes;
}

/**
 * USER: Home - Event list
 */
app.get('/', async (req, res) => {
  try {
    const { data: events, error } = await supabase
      .from('events')
      .select('id, title, description, date, payment_required, fee_amount')
      .order('date', { ascending: true });

    if (error) throw error;
    res.render('index', {
      events: events || [],
      success: req.query.success || '',
      pay_code: req.query.code || '',
      pay_event_id: req.query.event_id || '',
    });
  } catch (err) {
    console.error('GET / error:', err);
    res.status(500).send('이벤트를 불러오는 중 오류가 발생했습니다.');
  }
});

/**
 * USER: Submit registration
 * - DB has a unique index on (event_id, trimmed/lower name, normalized generation) to prevent dup.
 * - On 23505 (duplicate), redirect with ?success=dup
 */
app.post('/register', async (req, res) => {
  try {
    const event_id = (req.body.event_id || '').trim();
    const name = (req.body.name || '').trim();
    const generation = (req.body.generation || '').trim(); // optional
    const yesarang = (req.body.yesarang || '').trim();
    const yesarang_norm = normalizeYesarang(yesarang);
    const phone = normalizePhone(req.body.phone || '');

    if (!event_id || !name || !yesarang || !phone) {
      return res.redirect('/?success=invalid');
    }

    // Determine whether this event requires payment
    const { data: ev, error: evErr } = await supabase
      .from('events')
      .select('id, title, payment_required, fee_amount')
      .eq('id', event_id)
      .single();
    if (evErr) {
      console.error('POST /register event lookup error:', evErr);
      return res.redirect('/?success=error');
    }

    const paymentRequired = Boolean(ev?.payment_required) || Number(ev?.fee_amount || 0) > 0;

    let pay_code = null;
    if (paymentRequired) {
      pay_code = await generateUniquePayCode(event_id);
    }

    const { error } = await supabase
      .from('registrations')
      .insert([
        {
          event_id,
          name,
          generation,
          yesarang,
          yesarang_norm,
          phone,
          pay_code,
          paid: false,
        },
      ]);

    if (error) {
      const msg = String(error.message || '');
      // Duplicate registration (unique index violation)
      if (error.code === '23505' || msg.includes('duplicate key')) {
        return res.redirect('/?success=dup');
      }
      console.error('POST /register insert error:', error);
      return res.redirect('/?success=error');
    }

    if (paymentRequired && pay_code) {
      return res.redirect(`/?success=pay&code=${encodeURIComponent(pay_code)}&event_id=${encodeURIComponent(event_id)}`);
    }
    return res.redirect('/?success=true');
  } catch (err) {
    console.error('POST /register error:', err);
    return res.redirect('/?success=error');
  }
});

/**
 * ADMIN: Dashboard - Event list
 */
app.get('/admin', async (req, res) => {
  try {
    const { data: events, error } = await supabase
      .from('events')
      .select('id, title, description, date, payment_required, fee_amount')
      .order('date', { ascending: true });

    if (error) throw error;
    res.render('admin', { events: events || [] });
  } catch (err) {
    console.error('GET /admin error:', err);
    res.status(500).send('관리자 페이지 로드 중 오류가 발생했습니다.');
  }
});

/**
 * ADMIN: Add event
 */
app.post('/admin/add', async (req, res) => {
  try {
    const title = (req.body.title || '').trim();
    const description = (req.body.description || '').trim();
    const date = (req.body.date || '').trim();
    const payment_required = toBool(req.body.payment_required);
    const fee_amount_raw = (req.body.fee_amount || '').toString().trim();
    const fee_amount = fee_amount_raw ? Number(fee_amount_raw) : 0;

    if (!title) {
      return res.status(400).send('제목은 필수입니다.');
    }

    const payload = { title, description, payment_required: payment_required || fee_amount > 0, fee_amount: fee_amount > 0 ? fee_amount : 0 };
    if (date) payload.date = normalizeDate(date);

    const { error } = await supabase.from('events').insert([payload]);
    if (error) {
      console.error('POST /admin/add error:', error);
      return res.status(500).send('이벤트 생성 실패');
    }

    return res.redirect('/admin');
  } catch (err) {
    console.error('POST /admin/add error:', err);
    res.status(500).send('서버 오류');
  }
});

/**
 * ADMIN: Delete event
 * - Recommended: FK (event_id -> events.id) with ON DELETE CASCADE so related registrations are cleaned.
 */
app.post('/admin/delete/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).send('잘못된 요청');

    const { error } = await supabase.from('events').delete().eq('id', id);
    if (error) {
      console.error('POST /admin/delete error:', error);
      // RLS may block this unless using service role key
      return res.status(403).send('삭제 실패 (권한/정책 확인 필요)');
    }
    return res.sendStatus(200);
  } catch (err) {
    console.error('POST /admin/delete exception:', err);
    res.status(500).send('서버 오류');
  }
});

/**
 * ADMIN: Registrations fragment for modal
 * - Returns HTML fragment rendered by views/registrations.ejs
 */
app.get('/admin/registrations', async (req, res) => {
  try {
    const { event_id } = req.query;
    const filter_yesarang = (req.query.yesarang || '').toString().trim();
    const filter_yesarang_norm = normalizeYesarang(filter_yesarang);
    if (!event_id) return res.status(400).send('Missing event_id');

    const { data: ev, error: evErr } = await supabase
      .from('events')
      .select('id, title, payment_required, fee_amount')
      .eq('id', event_id)
      .single();
    if (evErr) throw evErr;

    let q = supabase
      .from('registrations')
      .select('id, name, generation, yesarang, yesarang_norm, phone, pay_code, paid')
      .eq('event_id', event_id);

    // 띄어쓰기/특수문자 차이를 줄이기 위해 정규화 컬럼으로 부분검색(contains) 지원
    if (filter_yesarang_norm) q = q.ilike('yesarang_norm', `%${filter_yesarang_norm}%`);

    // If no filter, show grouped 느낌을 위해 예사랑 -> 이름 순 정렬
    const { data, error } = await q
      .order('yesarang_norm', { ascending: true })
      .order('name', { ascending: true });

    if (error) throw error;
    res.render('registrations', {
      registrations: data || [],
      event: ev,
      filter_yesarang,
    });
  } catch (err) {
    console.error('GET /admin/registrations error:', err);
    res.status(500).send('명단을 불러오지 못했습니다.');
  }
});

/**
 * ADMIN: Upload transactions CSV/XLSX for an event
 * - Extract pay codes from the file
 * - Compare with registrations.pay_code for that event
 * - Mark matched registrations as paid
 * - Optional: reset all paid=false then recompute
 */
app.post('/admin/registrations/upload', upload.single('file'), async (req, res) => {
  try {
    const event_id = (req.query.event_id || '').toString().trim();
    const reset = toBool(req.body.reset);
    if (!event_id) return res.status(400).json({ ok: false, error: 'Missing event_id' });
    if (!req.file) return res.status(400).json({ ok: false, error: 'Missing file' });

    // Safety: only allow marking paid for events that require payment
    const { data: ev, error: evErr } = await supabase
      .from('events')
      .select('id, payment_required, fee_amount')
      .eq('id', event_id)
      .single();
    if (evErr) throw evErr;
    const paymentRequired = Boolean(ev?.payment_required) || Number(ev?.fee_amount || 0) > 0;
    if (!paymentRequired) {
      return res.status(400).json({ ok: false, error: 'payment_not_required' });
    }

    const codes = parseTransactionsFileToCodes(req.file);
    const codeList = Array.from(codes);

    // Load registrations for this event with pay codes
    const { data: regs, error: regErr } = await supabase
      .from('registrations')
      .select('id, pay_code, paid')
      .eq('event_id', event_id)
      .not('pay_code', 'is', null);
    if (regErr) throw regErr;

    if (reset) {
      const { error: resetErr } = await supabase
        .from('registrations')
        .update({ paid: false })
        .eq('event_id', event_id);
      if (resetErr) throw resetErr;
    }

    const regByCode = new Map();
    for (const r of regs || []) {
      if (r.pay_code) regByCode.set(String(r.pay_code).toUpperCase(), r);
    }

    const matchedIds = [];
    const unknownCodes = [];
    for (const c of codeList) {
      const code = String(c).toUpperCase();
      const reg = regByCode.get(code);
      if (reg) matchedIds.push(reg.id);
      else unknownCodes.push(code);
    }

    // Mark matched as paid
    let newlyPaid = 0;
    if (matchedIds.length > 0) {
      // Count newly paid (best-effort)
      const before = new Set((regs || []).filter(r => r.paid).map(r => r.id));
      matchedIds.forEach(id => { if (!before.has(id)) newlyPaid++; });

      // Update in chunks to avoid query size limits
      const chunkSize = 500;
      for (let i = 0; i < matchedIds.length; i += chunkSize) {
        const chunk = matchedIds.slice(i, i + chunkSize);
        const { error: upErr } = await supabase
          .from('registrations')
          .update({ paid: true })
          .in('id', chunk);
        if (upErr) throw upErr;
      }
    }

    return res.json({
      ok: true,
      codes_found: codeList.length,
      matched: matchedIds.length,
      newly_paid: newlyPaid,
      unknown_codes: unknownCodes.slice(0, 50),
    });
  } catch (err) {
    console.error('POST /admin/registrations/upload error:', err);
    return res.status(500).json({ ok: false, error: 'upload_failed' });
  }
});


app.set('trust proxy', true);

const host = process.env.HOST || '0.0.0.0';
app.listen(port, host, () => {
  console.log(`✅ Server listening on ${host}:${port}`);
});


module.exports = app;
