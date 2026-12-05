FROM node:22-alpine

# Install minimal toolchain needed for user project builds, git & fast search
RUN apk add --no-cache git ripgrep python3 bash util-linux \
  && mkdir -p /home/project \
  && chown -R node:node /home/project

WORKDIR /home/project
USER node

ENV HOME=/home/node \
    WORKSPACE=/home/project \
    NODE_ENV=development

EXPOSE 5173 3000 4173 8080

CMD ["sleep", "infinity"]
