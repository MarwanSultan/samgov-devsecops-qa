import { createServer } from "node:http";

const port = Number(process.env.MOCK_PORT ?? 4010);
const expectedApiKey = "mock-local-key";
const retryCounts = new Map();
const validNoticeTypes = new Set(["u", "p", "a", "r", "s", "o", "g", "k", "i"]);
const validSetAsideCodes = new Set(["SBA", "WOSB", "SDVOSBC", "8AN"]);

function sendJson(response, status, body, extraHeaders = {}) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...extraHeaders
  });
  response.end(JSON.stringify(body));
}

function parseSamDate(value) {
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(value ?? "")) return undefined;
  const [month, day, year] = value.split("/").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return date;
}

function validateCommonQuery(url) {
  const q = url.searchParams.get("q") ?? "";
  if (q.length > 128) return "Search text must be 128 characters or fewer.";
  if (/[&|{}^\\]/.test(q)) return "Search text contains unsupported characters.";

  const limitText = url.searchParams.get("limit");
  if (limitText !== null) {
    const limit = Number(limitText);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return "limit must be an integer between 1 and 100.";
    }
  }
  const offsetText = url.searchParams.get("offset");
  if (offsetText !== null && (!/^\d+$/.test(offsetText) || Number(offsetText) > 10000)) {
    return "offset must be an integer between 0 and 10000.";
  }
  return undefined;
}

function opportunityError(url) {
  const commonError = validateCommonQuery(url);
  if (commonError) return commonError;

  const fromText = url.searchParams.get("postedFrom");
  const toText = url.searchParams.get("postedTo");
  const from = parseSamDate(fromText);
  const to = parseSamDate(toText);
  if (!from || !to) return "postedFrom and postedTo must use MM/dd/yyyy.";
  if (from > to) return "postedFrom must not be later than postedTo.";
  if ((to - from) / 86_400_000 > 365) return "Date range must not exceed 365 days.";

  const ptype = url.searchParams.get("ptype");
  if (ptype && !validNoticeTypes.has(ptype)) return "ptype is not a supported notice type.";
  const ncode = url.searchParams.get("ncode");
  if (ncode && !/^\d{1,6}$/.test(ncode)) return "ncode must contain one to six digits.";
  const setAside = url.searchParams.get("typeOfSetAside");
  if (setAside && !validSetAsideCodes.has(setAside)) return "typeOfSetAside is not supported.";
  return undefined;
}

function opportunityData(url) {
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const limit = Number(url.searchParams.get("limit") ?? 10);
  if (offset >= 10000 || url.searchParams.get("q") === "no-results") {
    return { totalRecords: 0, limit, offset, opportunitiesData: [] };
  }
  const opportunities = [
    {
      noticeId: "MOCK-OPP-001",
      title: "Illustrative Cloud Support Solicitation",
      type: url.searchParams.get("ptype") ?? "o",
      naicsCode: url.searchParams.get("ncode") ?? "541511"
    },
    {
      noticeId: "MOCK-OPP-002",
      title: "Illustrative Federal Systems Opportunity",
      type: "r",
      naicsCode: "541330"
    }
  ];
  return {
    totalRecords: 2,
    limit,
    offset,
    opportunitiesData: opportunities.slice(offset, offset + limit)
  };
}

const searchPage = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>SAM.gov Mock Opportunity Search</title>
  </head>
  <body>
    <main>
      <h1>Contract Opportunities</h1>
      <form id="search-form">
        <label for="keyword">Keyword</label>
        <input id="keyword" name="keyword" type="search" maxlength="128" placeholder="Keyword">
        <label for="notice-type">Notice type</label>
        <select id="notice-type" name="noticeType">
          <option value="">All notice types</option>
          <option value="o">Solicitation</option>
          <option value="r">Sources sought</option>
          <option value="a">Award notice</option>
        </select>
        <button type="submit">Search</button>
      </form>
      <h2>Search results</h2>
      <ul aria-label="Search results" aria-live="polite"></ul>
      <p role="status"></p>
    </main>
    <script>
      const form = document.querySelector("#search-form");
      const results = document.querySelector('[aria-label="Search results"]');
      const status = document.querySelector('[role="status"]');
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const query = new URLSearchParams(new FormData(form));
        const response = await fetch("/api/mock/ui-search?" + query.toString());
        const payload = await response.json();
        results.replaceChildren();
        status.textContent = payload.items.length ? "" : "No results found";
        for (const item of payload.items) {
          const row = document.createElement("li");
          row.textContent = item.title;
          results.append(row);
        }
      });
    </script>
  </body>
</html>`;

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
  if (request.method !== "GET") {
    sendJson(response, 405, { code: "METHOD_NOT_ALLOWED", message: "Only GET is supported." });
    return;
  }
  if (url.pathname === "/health") {
    sendJson(response, 200, { status: "ok" });
    return;
  }
  if (url.pathname === "/" || url.pathname === "/search") {
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store"
    });
    response.end(searchPage);
    return;
  }
  if (url.pathname === "/api/mock/ui-search") {
    const keyword = url.searchParams.get("keyword") ?? "";
    const noticeType = url.searchParams.get("noticeType") ?? "";
    const noResults = keyword.toLowerCase() === "no-results";
    const items = noResults ? [] : [{
      title: `${noticeType ? `Notice ${noticeType}: ` : ""}${keyword || "Sample federal opportunity"}`
    }];
    sendJson(response, 200, { items });
    return;
  }
  if (!url.pathname.includes("/opportunities/") && !url.pathname.includes("/entity-information/")) {
    sendJson(response, 404, { code: "NOT_FOUND", message: "Resource not found." });
    return;
  }

  const apiKey = request.headers["x-api-key"] ?? url.searchParams.get("api_key");
  if (apiKey !== expectedApiKey) {
    sendJson(response, 401, {
      code: "UNAUTHORIZED",
      message: "A valid API key is required."
    });
    return;
  }

  const correlationId = String(request.headers["x-correlation-id"] ?? "no-correlation-id");
  const simulation = url.searchParams.get("simulate");
  if (simulation === "rate-limit" || simulation === "service-unavailable" || simulation === "always-unavailable") {
    const attemptKey = `${correlationId}:${simulation}`;
    const attempt = (retryCounts.get(attemptKey) ?? 0) + 1;
    retryCounts.set(attemptKey, attempt);
    if (simulation === "rate-limit" && attempt === 1) {
      sendJson(response, 429, { code: "RATE_LIMITED", message: "Retry the request." }, {
        "retry-after": "0",
        "x-mock-attempts": String(attempt)
      });
      return;
    }
    if (simulation === "service-unavailable" && attempt === 1) {
      sendJson(response, 503, { code: "TEMPORARILY_UNAVAILABLE", message: "Retry the request." }, {
        "x-mock-attempts": String(attempt)
      });
      return;
    }
    if (simulation === "always-unavailable") {
      sendJson(response, 503, { code: "TEMPORARILY_UNAVAILABLE", message: "Service unavailable." }, {
        "x-mock-attempts": String(attempt)
      });
      return;
    }
  }

  const attempts = retryCounts.get(`${correlationId}:${simulation}`) ?? 1;
  if (url.pathname.includes("/opportunities/")) {
    const error = opportunityError(url);
    if (error) {
      sendJson(response, 400, { code: "INVALID_REQUEST", message: error }, {
        "x-mock-attempts": String(attempts)
      });
      return;
    }
    sendJson(response, 200, opportunityData(url), { "x-mock-attempts": String(attempts) });
    return;
  }

  const commonError = validateCommonQuery(url);
  if (commonError) {
    sendJson(response, 400, { code: "INVALID_REQUEST", message: commonError }, {
      "x-mock-attempts": String(attempts)
    });
    return;
  }
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const totalRecords = offset >= 10000 ? 0 : 1;
  sendJson(response, 200, {
    totalRecords,
    entityData: totalRecords ? [{ ueiSAM: "MOCKUEI12345", legalBusinessName: "Mock Federal Supplier" }] : [],
    limit: Number(url.searchParams.get("limit") ?? 10),
    offset
  }, { "x-mock-attempts": String(attempts) });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`SAM.gov local mock listening on port ${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
