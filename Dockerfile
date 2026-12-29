FROM node:20-alpine

WORKDIR /app

# Install necessary dependencies for Prisma
RUN apk add --no-cache openssl python3 make g++

# Only copy package.json initially to cache the install step if unchanged
COPY package.json ./

# Install dependencies (will generate package-lock.json)
RUN npm install

# Copy everything else
COPY . .

# Generate Prisma client based on the local schema.prisma
RUN npx prisma generate

# Build Next.js standalone artifact during image build instead of container boot
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build && cp -r .next/static .next/standalone/.next/static && cp -r public .next/standalone/public

EXPOSE 3000

CMD ["node", ".next/standalone/server.js"]
