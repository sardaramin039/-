FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
WORKDIR /app

# Install XeLaTeX with Arabic/RTL script support and Vazirmatn Unicode font
RUN apt-get update && apt-get install -y --no-install-recommends \
    texlive-xetex \
    texlive-lang-arabic \
    texlive-latex-extra \
    texlive-fonts-recommended \
    fonts-vazirmatn \
    fontconfig \
    && rm -rf /var/lib/apt/lists/* \
    && fc-cache -f

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["npm", "start"]
