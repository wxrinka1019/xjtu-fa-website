/* =========================================================
   交大足协官网 - 统一学年规则工具模块
   定义：AAAA-AAAB学年 = AAAA年8月1日 至 AAAB年7月31日，且 B = A + 1
   ========================================================= */
const ACADEMIC_YEAR_START_MONTH = 8;
const ACADEMIC_YEAR_START_DAY = 1;

function getAcademicYearStartYearFromDate(dateInput) {
  if (!dateInput) return 0;
  if (dateInput instanceof Date) {
    if (Number.isNaN(dateInput.getTime())) return 0;
    const bj = new Date(dateInput.getTime() + 8 * 60 * 60 * 1000);
    const y = bj.getUTCFullYear();
    const mo = bj.getUTCMonth() + 1;
    return mo >= ACADEMIC_YEAR_START_MONTH ? y : y - 1;
  }
  const s = String(dateInput).trim();
  const m = s.match(/^(\d{4})[-/.年](\d{1,2})/);
  if (!m || m[1] === '9999') return 0;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  if (!Number.isFinite(y) || y < 1900 || y > 2200 || mo < 1 || mo > 12) return 0;
  return mo >= ACADEMIC_YEAR_START_MONTH ? y : y - 1;
}

function formatAcademicYearLabel(startYear) {
  const y = parseInt(startYear, 10);
  if (!Number.isFinite(y) || y < 1900 || y > 2200) return '';
  return `${y}-${y + 1}学年`;
}

function getAcademicYearRange(startYear) {
  const y = parseInt(startYear, 10);
  if (!Number.isFinite(y) || y < 1900 || y > 2200) return null;
  return {
    start_date: `${y}-08-01`,
    end_date: `${y + 1}-07-31`,
  };
}

function getAcademicYearFromDate(dateInput) {
  const startY = getAcademicYearStartYearFromDate(dateInput);
  if (!startY) return null;
  const range = getAcademicYearRange(startY);
  return {
    year: startY,
    end_year: startY + 1,
    label: formatAcademicYearLabel(startY),
    start_date: range.start_date,
    end_date: range.end_date,
  };
}

function parseAcademicYear(rawAcademicYear, fallbackDateInput) {
  const raw = String(rawAcademicYear || '').trim();
  const mRange = raw.match(/(\d{4})\s*[-—–~]\s*(\d{4})/);
  if (mRange) {
    const y1 = parseInt(mRange[1], 10);
    const y2 = parseInt(mRange[2], 10);
    return {
      year: y1,
      end_year: y1 + 1,
      label: formatAcademicYearLabel(y1),
      is_consecutive: y2 === y1 + 1,
    };
  }
  const fromDate = getAcademicYearFromDate(fallbackDateInput);
  if (fromDate) {
    return {
      year: fromDate.year,
      end_year: fromDate.end_year,
      label: fromDate.label,
      is_consecutive: true,
    };
  }
  const mYear = raw.match(/(\d{4})/);
  if (mYear) {
    const y = parseInt(mYear[1], 10);
    return {
      year: y,
      end_year: y + 1,
      label: formatAcademicYearLabel(y),
      is_consecutive: true,
    };
  }
  return {
    year: 0,
    end_year: 0,
    label: raw || '常规学年',
    is_consecutive: false,
  };
}

function validateAndNormalizeAcademicYear(rawAcademicYear, fallbackDateInput) {
  const raw = String(rawAcademicYear || '').trim();
  if (raw) {
    const m = raw.match(/^(\d{4})\s*[-—–~]\s*(\d{4})(?:\s*学年)?$/);
    if (!m) {
      return {
        ok: false,
        error: '学年格式须为 AAAA-AAAB学年（如 2025-2026学年，后一年须为前一年加 1）',
      };
    }
    const y1 = parseInt(m[1], 10);
    const y2 = parseInt(m[2], 10);
    if (!Number.isFinite(y1) || y1 < 1900 || y1 > 2200 || y2 !== y1 + 1) {
      return {
        ok: false,
        error: '学年格式须为 AAAA-AAAB学年（如 2025-2026学年，后一年须为前一年加 1）',
      };
    }
    return {
      ok: true,
      year: y1,
      label: formatAcademicYearLabel(y1),
    };
  }

  const fromDate = getAcademicYearFromDate(fallbackDateInput);
  if (fromDate) {
    return {
      ok: true,
      year: fromDate.year,
      label: fromDate.label,
    };
  }

  return {
    ok: false,
    error: '请选择学年（如 2025-2026学年）',
  };
}

module.exports = {
  ACADEMIC_YEAR_START_MONTH,
  ACADEMIC_YEAR_START_DAY,
  getAcademicYearStartYearFromDate,
  formatAcademicYearLabel,
  getAcademicYearRange,
  getAcademicYearFromDate,
  parseAcademicYear,
  validateAndNormalizeAcademicYear,
};
