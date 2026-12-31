FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
FROM deps AS app
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ARG AVIATE_BUILD_ID
RUN AVIATE_BUILD_ID="$AVIATE_BUILD_ID" npm run build
ENV NODE_ENV=production
EXPOSE 3000
CMD ["npm", "start"]
