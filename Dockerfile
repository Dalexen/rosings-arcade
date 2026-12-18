# =============================================================================
# Rosings Arcade container image. Plain Node.js: no other programs needed.
# (Ruffle, the Flash player, is downloaded into /data on first start.)
# =============================================================================
# Small official Node.js image (Alpine Linux).
FROM node:22-alpine
# Run the app from /app.
WORKDIR /app
# Copy the application code (see .dockerignore for what's left out).
COPY app/ /app/
# Saved games, pictures, Ruffle and the library list live in /data.
RUN mkdir -p /data
# 8087: the pages. 8089: the games themselves (kept on their own port for safety).
EXPOSE 8087 8089
# Ask the app whether it's healthy every 30 seconds.
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8087/health || exit 1
# Start the server.
CMD ["node", "server.js"]
