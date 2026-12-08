import http from 'node:http'

const args = process.argv.slice(2)
const value = (name) => args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1)
const port = Number(value('--port'))
const token = value('--ServerApp.token') ?? ''

if (!port) {
  console.error('fake-jupyter: missing --port')
  process.exit(1)
}

const server = http.createServer((request, response) => {
  if (request.url?.startsWith('/api')) {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end('{}')
    return
  }
  response.writeHead(302, { location: `/lab?token=${encodeURIComponent(token)}` })
  response.end()
})

server.listen(port, '127.0.0.1', () => {
  console.log(`http://127.0.0.1:${port}/lab?token=${token}`)
})

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => server.close(() => process.exit(0)))
}
