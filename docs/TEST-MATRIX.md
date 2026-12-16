# Test Matrix

This suite contains exactly five test cases in each category (25 total). Parameterized cases are generated from five rows in `config/test-data.ts`.

| Category | Test file / tag | Coverage | Default execution |
|---|---|---|---|
| Positive | `tests/api/positive.spec.ts` `@api @positive @smoke` | Opportunities and entity API status, JSON content type, Zod schema, pagination, correlation attachment, latency threshold | Local mock |
| Negative | `tests/api/negative.spec.ts` `@api @negative @regression` | Missing, blank, and invalid API key; missing dates; malformed dates; invalid notice type; disallowed characters; excessive query length; malformed numeric input; safe error envelopes | Local mock |
| Boundary | `tests/api/boundary.spec.ts` `@api @boundary @regression` | Min/max page size, first/beyond-last offset, same-day and maximum date windows, overlong date span, deterministic 429/503 retry and retry cap | Local mock |
| Parameterized | `tests/api/parameterized.spec.ts` `@api @param @regression` | Fixture-driven NAICS, notice type, and set-aside filters | Local mock |
| UI | `tests/ui/search-portal.spec.ts` `@ui` | Keyword search, notice-type filter, maximum keyword length, explicit no-results state | Local mock |

## Contract assertions

`OpportunitiesResponseSchema` requires `totalRecords` and `opportunitiesData`; `EntityResponseSchema` requires a nonnegative `totalRecords`; `ApiErrorSchema` requires a controlled error detail. Extra upstream fields are preserved to allow additive contract evolution. Strengthen schema requirements only from the current official endpoint specification and observed permitted responses.

## Live-test limitations

The mock tests establish client behavior and framework wiring, not SAM.gov uptime or data correctness. Live results can legitimately be empty and may vary with permissions, rate limits, API version, and query parameters. Run live tests sparingly in Alpha first; never assert seeded mock records against SAM.gov.
