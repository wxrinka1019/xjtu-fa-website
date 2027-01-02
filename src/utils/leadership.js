const { sanitizeUrl } = require('./sanitize');
const { formatAcademicYearLabel } = require('./academic-year');

function isPresidiumRole(role) {
  const r = String(role || '').trim();
  if (!r) return false;
  if (/副?部长|主任|干事|编辑|摄影|美工/.test(r) && !/(会长|社长|主席|团长|秘书长|书记)/.test(r)) {
    return false;
  }
  return /(会长|社长|主席|团长|秘书长|书记|顾问)/.test(r);
}

function splitLegacyNames(rawName) {
  const s = String(rawName || '').trim();
  if (!s) return [];
  return s
    .split(/[\r\n、，,;；]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function sanitizeMemberItem(item) {
  if (!item || typeof item !== 'object') return null;
  const name = String(item.name || '').trim().slice(0, 60);
  const role = String(item.role || '').trim().slice(0, 50);
  const photoUrl = sanitizeUrl(String(item.photo_url || '').trim());
  if (!name && !role && !photoUrl) return null;
  return {
    name,
    role,
    photo_url: photoUrl,
  };
}

function normalizeLeadershipTerm(t) {
  if (!t || typeof t !== 'object') return null;
  const term = String(t.term || '').trim().slice(0, 40);
  if (!term) return null;
  const rawYearRange = String(t.year_range || '').trim().slice(0, 40);
  const yrMatch = rawYearRange.match(/(\d{4})\s*[-—–~]\s*(\d{4})/);
  const yearRange = yrMatch ? formatAcademicYearLabel(parseInt(yrMatch[1], 10)) : rawYearRange;
  const note = String(t.note || '').trim().slice(0, 300);

  let presidium = [];
  let ministers = [];

  if (Array.isArray(t.presidium) || Array.isArray(t.ministers)) {
    presidium = (Array.isArray(t.presidium) ? t.presidium : [])
      .slice(0, 40)
      .map(sanitizeMemberItem)
      .filter(Boolean);
    ministers = (Array.isArray(t.ministers) ? t.ministers : [])
      .slice(0, 80)
      .map(sanitizeMemberItem)
      .filter(Boolean);
  } else if (Array.isArray(t.members)) {
    for (const m of t.members.slice(0, 80)) {
      if (!m || typeof m !== 'object') continue;
      const role = String(m.role || '').trim().slice(0, 50);
      const photoUrl = sanitizeUrl(String(m.photo_url || '').trim());
      const names = splitLegacyNames(m.name);
      const bucket = isPresidiumRole(role) ? presidium : ministers;
      if (!names.length) {
        if (role) {
          bucket.push({ name: '', role, photo_url: photoUrl });
        }
      } else {
        names.forEach((nm, idx) => {
          bucket.push({
            name: nm.slice(0, 60),
            role,
            photo_url: idx === 0 ? photoUrl : '',
          });
        });
      }
    }
  }

  return {
    term,
    year_range: yearRange,
    note,
    presidium,
    ministers,
  };
}

function normalizeLeadershipTerms(rawTerms) {
  if (!Array.isArray(rawTerms)) return [];
  return rawTerms
    .slice(0, 80)
    .map(normalizeLeadershipTerm)
    .filter(Boolean);
}

module.exports = {
  isPresidiumRole,
  normalizeLeadershipTerm,
  normalizeLeadershipTerms,
};
