FROM node:22-alpine
WORKDIR /app
COPY whatsapp-receiver/server.cjs ./server.cjs
USER node
CMD ["node", "server.cjs"]
