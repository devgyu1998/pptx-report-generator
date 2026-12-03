# 실행: docker compose up --build  (설계서 9장)
# Next.js standalone 출력으로 실행에 필요한 파일만 담는다

# 1) 의존성 설치
FROM node:26-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# 2) 빌드. API 키는 쓰지 않는다 (모델 목록은 요청마다 실행 환경의 키로 정한다)
FROM node:26-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# 3) 실행
FROM node:26-slim AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
COPY --from=build /app/.next/standalone ./
# standalone 출력에 들어가지 않는 정적 파일
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# 렌더러가 실행 중에 process.cwd()/assets에서 읽는 표지 이미지 (빌드 추적에 잡히지 않는다)
COPY --from=build /app/assets ./assets
# 결과 PPTX는 /tmp에 임시 보관하므로 root가 아니어도 된다
USER node
EXPOSE 3000
CMD ["node", "server.js"]
