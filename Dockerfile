FROM node:24-bookworm-slim
WORKDIR /srv
RUN mkdir -p /data && chown node:node /data && chmod 700 /data
COPY --chown=node:node app ./app
ENV ANNECY_DIR=/data ANNECY_PORT=39172 NODE_ENV=production
USER node
EXPOSE 39172
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD ["node","-e","require('http').get({hostname:'127.0.0.1',port:39172,path:'/version',headers:{host:new URL(process.env.ANNECY_ORIGIN).host}},res=>process.exit(res.statusCode===200?0:1)).on('error',()=>process.exit(1))"]
CMD ["node","app/server.mjs"]
