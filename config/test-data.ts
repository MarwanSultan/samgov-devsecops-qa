export interface OpportunitySearchCase {
  name: string;
  ptype: string;
  ncode: string;
  typeOfSetAside: string;
}

function formatSamDate(date: Date): string {
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${month}/${day}/${date.getUTCFullYear()}`;
}

const today = new Date();
const sevenDaysAgo = new Date(today);
sevenDaysAgo.setUTCDate(sevenDaysAgo.getUTCDate() - 7);

export const testData = {
  validApiKey: "mock-local-key",
  dateWindow: {
    postedFrom: formatSamDate(sevenDaysAgo),
    postedTo: formatSamDate(today)
  },
  invalidApiKeys: ["", "not-a-valid-key"],
  paginationBounds: {
    minimumLimit: 1,
    maximumLimit: 100,
    firstOffset: 0,
    beyondAvailableOffset: 10000
  },
  maxDateSpanDays: 365,
  parameterizedOpportunitySearches: [
    { name: "solicitation with IT NAICS", ptype: "o", ncode: "541511", typeOfSetAside: "" },
    { name: "sources sought with engineering NAICS", ptype: "r", ncode: "541330", typeOfSetAside: "SBA" },
    { name: "award notice with construction NAICS", ptype: "a", ncode: "236220", typeOfSetAside: "WOSB" },
    { name: "pre-solicitation with healthcare NAICS", ptype: "p", ncode: "621111", typeOfSetAside: "" },
    { name: "special notice with cyber NAICS", ptype: "s", ncode: "541512", typeOfSetAside: "SDVOSBC" }
  ] satisfies OpportunitySearchCase[],
  validNoticeTypes: ["u", "p", "a", "r", "s", "o", "g", "k", "i"],
  validSetAsideCodes: ["SBA", "WOSB", "SDVOSBC", "8AN"],
  invalidQueries: [
    { name: "bad date format", params: { postedFrom: "2026-01-01" } },
    { name: "invalid notice type", params: { ptype: "invalid" } },
    { name: "unsupported characters", params: { q: "bad&query|value" } },
    { name: "oversized query", params: { q: "x".repeat(129) } }
  ]
};
