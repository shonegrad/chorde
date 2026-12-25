FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001

COPY packages/api/package.json ./package.json
RUN node -e "const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json','utf8'));delete p.dependencies['@chorde/shared'];delete p.devDependencies;fs.writeFileSync('package.json',JSON.stringify(p,null,2));" \
  && npm install --omit=dev --no-audit --no-fund

COPY packages/shared/package.json ./node_modules/@chorde/shared/package.json
COPY packages/shared/dist ./node_modules/@chorde/shared/dist
COPY packages/api/dist ./dist

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js"]
