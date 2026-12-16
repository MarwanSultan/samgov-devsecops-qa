FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-bookworm-slim AS test
ENV CI=true \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    MOCK_SERVER_EXTERNAL=true \
    SAM_ENV=mock \
    SAM_API_BASE_URL=http://mock:4010 \
    SAM_UI_BASE_URL=http://mock:4010
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends openjdk-17-jre-headless \
    && rm -rf /var/lib/apt/lists/*
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY . .
RUN npx playwright install --with-deps chromium \
    && npm run typecheck \
    && npm run test:dashboard
CMD ["npm", "run", "test:mock-ci"]
