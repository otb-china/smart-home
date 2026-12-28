FROM node:22-alpine
RUN apk add --no-cache chromium && mkdir /app
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY gateway.mjs snapshot.mjs publish.mjs app.mjs ./
CMD ["node","app.mjs"]
