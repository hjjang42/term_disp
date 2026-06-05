(function (global) {
  const TERMINAL_NAME = "동서울 터미널";
  const UNAVAILABLE_REGIONS = ["제주권"];
  const JEJU_DEST_PATTERN = /제주|서귀포/;

  const COLUMN_WEIGHTS = {
    지역정보: 1,
    출발시간: 1,
    도착지: 1.5,
    잔여좌석: 0.9,
    방향: 0.7,
    승차홈: 0.7,
    요금정보: 1,
  };

  const DEFAULT_REGION_KEYWORDS = {
    수도권: ["서울", "인천", "경기", "수원", "성남", "고양", "용인", "부천", "안산", "안양", "평택", "시흥", "김포", "의정부", "광명", "파주", "이천", "오산", "하남", "구리", "양주", "의왕", "군포", "남양주"],
    강원권: ["강원", "원주", "춘천", "강릉", "속초", "동해", "태백", "삼척", "홍천", "횡성", "영월", "정선", "철원", "화천", "양구", "인제", "고성", "평창"],
    충청권: ["충청", "대전", "청주", "충주", "제천", "천안", "아산", "공주", "보령", "서산", "논산", "계룡", "세종", "당진", "금산", "부여", "서천", "청양", "홍성", "예산", "태안", "옥천", "영동", "진천", "음성", "단양", "증평", "보은"],
    영남권: ["영남", "부산", "대구", "울산", "경북", "경남", "창원", "포항", "구미", "경주", "김해", "진주", "거제", "통영", "사천", "밀양", "양산", "영주", "안동", "상주", "문경", "마산", "진해"],
    호남권: ["호남", "광주", "전북", "전남", "전주", "익산", "군산", "정읍", "남원", "김제", "목포", "여수", "순천", "나주", "광양", "담양", "고흥", "보성", "화순", "장흥", "강진", "해남", "영암", "무안", "완도", "진도"],
  };

  const REGION_ORDER = ["수도권", "강원권", "충청권", "영남권", "호남권"];

  let regionKeywords = [];

  function splitLine(line) {
    if (line.includes("\t")) return line.split("\t").map((s) => s.trim());
    if (line.includes(",")) return line.split(",").map((s) => s.trim());
    return [line.trim()];
  }

  function filterRegionMap(map) {
    const filtered = {};
    for (const [region, keywords] of Object.entries(map)) {
      if (UNAVAILABLE_REGIONS.includes(region)) continue;
      filtered[region] = keywords;
    }
    return filtered;
  }

  function buildKeywordList(map) {
    const list = [];
    for (const [region, keywords] of Object.entries(filterRegionMap(map))) {
      for (const kw of keywords) {
        if (kw) list.push({ region, keyword: kw });
      }
    }
    list.sort((a, b) => b.keyword.length - a.keyword.length);
    return list;
  }

  function parseRegionalInfo(text) {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith("#"));

    let section = "";
    const regionMap = {};
    let departHeaders = [];
    const departRows = [];

    for (const line of lines) {
      if (/^\[/.test(line)) {
        section = line.replace(/[\[\]]/g, "").trim();
        continue;
      }

      const parts = splitLine(line);
      if (section === "권역" && parts.length >= 2) {
        const region = parts[0];
        if (UNAVAILABLE_REGIONS.includes(region)) continue;
        const keywords = parts
          .slice(1)
          .join(",")
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean);
        regionMap[region] = (regionMap[region] || []).concat(keywords);
        continue;
      }

      if (section === "출발") {
        if (departHeaders.length === 0 && parts.length > 1) {
          departHeaders = parts;
          continue;
        }
        if (departHeaders.length > 0) departRows.push(parts);
      }
    }

    const hasSections = Object.keys(regionMap).length > 0 || departHeaders.length > 0;

    if (hasSections) {
      const activeMap = filterRegionMap(
        Object.keys(regionMap).length > 0 ? regionMap : DEFAULT_REGION_KEYWORDS
      );
      regionKeywords = buildKeywordList(activeMap);
      const headers = ["지역정보", ...departHeaders];
      return { headers, rows: departRows, regionMap: activeMap };
    }

    const firstParts = splitLine(lines[0]);
    if (firstParts.length > 1) {
      const activeMap = filterRegionMap(DEFAULT_REGION_KEYWORDS);
      regionKeywords = buildKeywordList(activeMap);
      const headers = firstParts;
      const rows = lines.slice(1).map(splitLine).filter((r) => r.some(Boolean));
      return { headers, rows, regionMap: activeMap };
    }

    const activeMap = filterRegionMap(DEFAULT_REGION_KEYWORDS);
    regionKeywords = buildKeywordList(activeMap);
    return { headers: lines, rows: [], regionMap: activeMap };
  }

  function resolveRegion(destination) {
    const dest = String(destination).replace(/\s/g, "");
    for (const { region, keyword } of regionKeywords) {
      if (dest.includes(keyword)) return region;
    }
    return "미분류";
  }

  function getDestination(headers, row) {
    const dataHeaders = headers.filter((h) => !h.includes("지역"));
    const destIdx = dataHeaders.findIndex((h) => h.includes("도착"));
    if (destIdx < 0) return "";
    const fullRow = row.length === headers.length;
    return fullRow
      ? row[headers.findIndex((h) => h.includes("도착"))] ?? ""
      : row[destIdx] ?? "";
  }

  function isOperableRoute(headers, row) {
    const dest = String(getDestination(headers, row)).replace(/\s/g, "");
    if (JEJU_DEST_PATTERN.test(dest)) return false;
    return !UNAVAILABLE_REGIONS.includes(resolveRegion(getDestination(headers, row)));
  }

  function filterDepartures(headers, rows) {
    return rows.filter((row) => isOperableRoute(headers, row));
  }

  function getCellValue(header, headers, row) {
    const regionIdx = headers.findIndex((h) => h.includes("지역"));
    const dataHeaders = headers.filter((h) => !h.includes("지역"));
    const fullRow = row.length === headers.length;

    if (header.includes("지역")) {
      const destIdx = dataHeaders.findIndex((h) => h.includes("도착"));
      const dest =
        destIdx < 0
          ? ""
          : fullRow
            ? row[headers.findIndex((h) => h.includes("도착"))]
            : row[destIdx];
      if (fullRow && regionIdx >= 0 && row[regionIdx] && !/^\d/.test(row[regionIdx])) {
        const manual = row[regionIdx];
        if (/권$/.test(manual)) return manual;
      }
      return resolveRegion(dest);
    }

    if (fullRow) return row[headers.indexOf(header)] ?? "—";
    const dataIdx = dataHeaders.indexOf(header);
    return dataIdx >= 0 ? row[dataIdx] ?? "—" : "—";
  }

  function buildColumnTemplate(headers) {
    const weights = headers.map(
      (h, i) => COLUMN_WEIGHTS[h] ?? [1, 1, 1.5, 0.9, 0.8, 0.8, 1][i] ?? 1
    );
    return weights.map((w) => `${w}fr`).join(" ");
  }

  function normalizeTime(str) {
    const m = String(str).match(/(\d{1,2}):(\d{2})/);
    if (!m) return null;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }

  function isImminent(departureTimeStr) {
    const dep = normalizeTime(departureTimeStr);
    if (dep == null) return false;
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const diff = dep - nowMin;
    return diff >= 0 && diff <= 20;
  }

  function isSoldOut(value) {
    return /매진|만석|0|sold/i.test(String(value).trim());
  }

  function seatClass(value) {
    const v = String(value).trim();
    if (isSoldOut(v)) return "soldout";
    const n = parseInt(v.replace(/[^\d]/g, ""), 10);
    if (!Number.isNaN(n) && n <= 5) return "few";
    return "available";
  }

  function formatFare(value) {
    const v = String(value).trim();
    if (/원/.test(v)) return v;
    const n = v.replace(/[^\d]/g, "");
    if (n) return Number(n).toLocaleString("ko-KR") + "원";
    return v;
  }

  function cellClass(header, value) {
    const h = header.trim();
    if (h.includes("지역")) return "cell-region";
    if (h.includes("출발") && h.includes("시간")) return "cell-time";
    if (h.includes("도착")) return "cell-dest";
    if (h.includes("잔여") || h.includes("좌석"))
      return `cell-seats ${seatClass(value)}`;
    if (h.includes("방향")) return "cell-direction";
    if (h.includes("홈") || h.includes("승차")) return "cell-platform";
    if (h.includes("요금")) return "cell-fare";
    return "";
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function headerByKeyword(headers, keyword) {
    return headers.find((h) => h.includes(keyword)) ?? "";
  }

  function rowsToRecords(headers, rows) {
    const timeH = headerByKeyword(headers, "출발");
    const seatsH = headerByKeyword(headers, "잔여") || headerByKeyword(headers, "좌석");
    const dirH = headerByKeyword(headers, "방향");
    const platformH = headerByKeyword(headers, "승차") || headerByKeyword(headers, "홈");
    const fareH = headerByKeyword(headers, "요금");

    return rows.map((row) => {
      const dest = getDestination(headers, row);
      const time = timeH ? getCellValue(timeH, headers, row) : "";
      return {
        time,
        timeMin: normalizeTime(time),
        dest,
        region: resolveRegion(dest),
        seats: seatsH ? getCellValue(seatsH, headers, row) : "",
        direction: dirH ? getCellValue(dirH, headers, row) : "",
        platform: platformH ? getCellValue(platformH, headers, row) : "",
        fare: fareH ? getCellValue(fareH, headers, row) : "",
        soldOut: seatsH ? isSoldOut(getCellValue(seatsH, headers, row)) : false,
        imminent: isImminent(time),
      };
    });
  }

  function groupByRegion(records) {
    const groups = {};
    for (const r of records) {
      const key = r.region || "미분류";
      if (!groups[key]) groups[key] = [];
      groups[key].push(r);
    }
    for (const list of Object.values(groups)) {
      list.sort((a, b) => (a.timeMin ?? 9999) - (b.timeMin ?? 9999));
    }
    return groups;
  }

  async function loadDepartures() {
    const res = await fetch("지역정보.txt", { cache: "no-store" });
    if (!res.ok) throw new Error(res.statusText);
    const text = await res.text();
    const parsed = parseRegionalInfo(text);
    if (parsed.headers.length === 0) throw new Error("empty");
    const filtered = filterDepartures(parsed.headers, parsed.rows);
    return { headers: parsed.headers, rows: filtered, records: rowsToRecords(parsed.headers, filtered) };
  }

  global.DepartureData = {
    TERMINAL_NAME,
    REGION_ORDER,
    UNAVAILABLE_REGIONS,
    COLUMN_WEIGHTS,
    parseRegionalInfo,
    filterDepartures,
    getCellValue,
    getDestination,
    resolveRegion,
    buildColumnTemplate,
    isImminent,
    isSoldOut,
    seatClass,
    formatFare,
    cellClass,
    escapeHtml,
    rowsToRecords,
    groupByRegion,
    loadDepartures,
  };
})(window);
