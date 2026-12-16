FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY public ./public
COPY supabase ./supabase
COPY README.md architecture.md requirements.md ./
COPY docs ./docs

EXPOSE 3000
CMD ["node", "src/server.js"]
