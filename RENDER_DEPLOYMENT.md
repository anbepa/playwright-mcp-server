# Deploying Playwright MCP Server on Render

This guide explains how to deploy the Playwright MCP Server on Render with proper HTTP/SSE transport configuration.

## Overview

The Playwright MCP Server can be deployed on Render using the provided `render.yaml` configuration. The deployment uses an HTTP wrapper (`mcp-http-server.js`) to expose the MCP server through HTTP/SSE endpoints instead of the default stdio transport.

## Architecture

```
Client (HTTP/SSE) → Render (Port 3000) → mcp-http-server.js → Playwright MCP CLI → Playwright
```

### Key Components

1. **mcp-http-server.js**: HTTP/SSE wrapper that provides:
   - `GET /health` - Health check endpoint
   - `GET /mcp` - Server-Sent Events (SSE) endpoint for streaming
   - `POST /mcp` - JSON-RPC endpoint for request/response

2. **render.yaml**: Render configuration with:
   - Proper build command (installs dependencies and Chromium)
   - Correct start command (runs HTTP server)
   - Environment variables configuration
   - Health check path

## Deployment Steps

### Option 1: Deploy via Render Dashboard

1. **Fork this repository** to your GitHub account

2. **Go to Render Dashboard**
   - Visit [https://render.com](https://render.com)
   - Sign in with your GitHub account

3. **Create New Web Service**
   - Click "New +" → "Web Service"
   - Connect your GitHub repository
   - Render will automatically detect the `render.yaml` file

4. **Configure the service** (if not auto-detected):
   - **Name**: `playwright-mcp`
   - **Environment**: `Node`
   - **Build Command**: 
     ```bash
     npm install -g pnpm && pnpm install && npx playwright install --with-deps chromium
     ```
   - **Start Command**: 
     ```bash
     node mcp-http-server.js
     ```
   - **Plan**: Free (or your preferred plan)

5. **Add Environment Variables** (optional):
   - `NODE_ENV`: `production`
   - `MCP_TRANSPORT`: `http`

6. **Deploy**
   - Click "Create Web Service"
   - Wait for the build and deployment to complete (5-10 minutes)

### Option 2: Deploy via Render Blueprint

1. **Click the Deploy Button**

   [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/anbepa/playwright-mcp-server)

2. **Configure your service**
   - Enter a unique service name
   - Select your region
   - Choose your plan

3. **Deploy**
   - Click "Apply"
   - Wait for deployment to complete

### Option 3: Deploy via Render CLI

```bash
# Install Render CLI
curl -fsSL https://render.com/install.sh | bash

# Login to Render
render login

# Create service from render.yaml
render blueprint deploy
```

## Verification

Once deployed, verify your service is working:

### 1. Check Health Endpoint

```bash
curl https://your-service.onrender.com/health
```

Expected response:
```json
{
  "status": "healthy",
  "timestamp": "2025-12-12T22:00:00.000Z",
  "transport": "http",
  "endpoint": "/mcp"
}
```

### 2. Test SSE Endpoint

```bash
curl -N https://your-service.onrender.com/mcp
```

You should see Server-Sent Events stream:
```
data: {"type":"connected","sessionId":"1234567890"}

data: ...
```

### 3. Test JSON-RPC Endpoint

```bash
curl -X POST https://your-service.onrender.com/mcp \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "method": "tools/list",
    "params": {},
    "id": 1
  }'
```

## Configuration

### Environment Variables

| Variable | Description | Default | Required |
|----------|-------------|---------|----------|
| `PORT` | Server port | `3000` | No (auto-assigned by Render) |
| `NODE_ENV` | Node environment | `development` | Recommended: `production` |
| `MCP_TRANSPORT` | Transport type | `stdio` | Recommended: `http` |

### Resource Requirements

- **Memory**: Minimum 512MB (1GB+ recommended)
- **CPU**: Shared CPU is sufficient for light usage
- **Disk**: Minimum 1GB for Playwright browsers

### Scaling

For production workloads:

1. **Upgrade Plan**: Consider upgrading to a paid plan for:
   - More memory (2GB+)
   - Faster CPUs
   - No cold starts

2. **Horizontal Scaling**: Enable auto-scaling in Render dashboard

3. **Browser Selection**: For better performance, the default configuration only installs Chromium. To install all browsers, modify the build command in `render.yaml`:
   ```yaml
   buildCommand: |
     npm install -g pnpm
     pnpm install
     npx playwright install --with-deps  # Installs all browsers
   ```

## Endpoints

### Health Check
**GET** `/health`

Returns server health status.

**Response:**
```json
{
  "status": "healthy",
  "timestamp": "2025-12-12T22:00:00.000Z",
  "transport": "http",
  "endpoint": "/mcp"
}
```

### Server-Sent Events (SSE)
**GET** `/mcp`

Opens a persistent SSE connection for streaming MCP messages.

**Usage:**
```javascript
const eventSource = new EventSource('https://your-service.onrender.com/mcp');

eventSource.onmessage = (event) => {
  const data = JSON.parse(event.data);
  console.log('Received:', data);
};
```

### JSON-RPC
**POST** `/mcp`

Send JSON-RPC requests to the MCP server.

**Request:**
```json
{
  "jsonrpc": "2.0",
  "method": "tools/list",
  "params": {},
  "id": 1
}
```

**Response:**
```json
{
  "jsonrpc": "2.0",
  "result": {
    "tools": [...]
  },
  "id": 1
}
```

## Troubleshooting

### Build Failures

**Issue**: Build fails during Playwright installation

**Solution**:
1. Check Render logs for specific errors
2. Ensure sufficient memory (upgrade plan if needed)
3. Try installing only Chromium:
   ```bash
   npx playwright install --with-deps chromium
   ```

### Cold Starts

**Issue**: First request is slow after inactivity

**Solution**:
- This is expected on the free tier
- Upgrade to a paid plan to avoid cold starts
- Or implement a keep-alive ping

### Memory Issues

**Issue**: Server crashes with out-of-memory errors

**Solution**:
1. Upgrade to a plan with more memory
2. Install only the browsers you need
3. Implement browser instance pooling

### Connection Timeouts

**Issue**: Requests timeout

**Solution**:
1. Check health endpoint first
2. Verify service is running in Render dashboard
3. Check Render logs for errors
4. Ensure your client has proper timeout settings

## Monitoring

### Render Dashboard

1. **Logs**: View real-time logs in the Render dashboard
2. **Metrics**: Monitor CPU, memory, and network usage
3. **Events**: Track deployments and service events

### Health Checks

Render automatically monitors the `/health` endpoint:
- **Interval**: Every 30 seconds
- **Timeout**: 10 seconds
- **Failure threshold**: 3 consecutive failures

### Custom Monitoring

Set up external monitoring with services like:
- UptimeRobot
- Pingdom  
- New Relic
- Datadog

## Cost Optimization

### Free Tier Limitations

- 750 hours/month of free usage
- Services spin down after 15 minutes of inactivity
- Cold start latency on first request

### Tips for Free Tier

1. **Scheduled Pings**: Keep service awake during business hours
   ```bash
   # Example: cron job to ping every 10 minutes
   */10 * * * * curl https://your-service.onrender.com/health
   ```

2. **Browser Selection**: Only install browsers you need

3. **Request Batching**: Batch multiple operations when possible

### Production Deployment

For production, consider:
- **Starter Plan** ($7/month): No cold starts, always-on
- **Standard Plan** ($25/month): More resources, better performance
- **Pro Plan** ($85/month): High performance, priority support

## Security

### Best Practices

1. **Environment Variables**: Store sensitive data in Render environment variables
2. **HTTPS**: Render provides free SSL certificates
3. **Authentication**: Add authentication middleware if needed:
   ```javascript
   // Add to mcp-http-server.js
   const AUTH_TOKEN = process.env.AUTH_TOKEN;
   
   if (req.headers.authorization !== `Bearer ${AUTH_TOKEN}`) {
     res.writeHead(401);
     res.end();
     return;
   }
   ```

4. **Rate Limiting**: Consider adding rate limiting for production:
   ```bash
   npm install express-rate-limit
   ```

### Network Security

- Render services are publicly accessible by default
- Use Render's private networking for internal services
- Configure IP allowlists if needed

## Updates and Maintenance

### Auto-Deploy

The service is configured for auto-deploy:
- Push to your main branch
- Render automatically rebuilds and redeploys
- Zero-downtime deployments

### Manual Deploy

1. Go to Render dashboard
2. Select your service
3. Click "Manual Deploy" → "Deploy latest commit"

### Rollback

1. Go to Render dashboard
2. Select your service
3. Click "Rollback" and choose a previous deployment

## Support

### Render Support

- Documentation: [https://render.com/docs](https://render.com/docs)
- Community: [https://community.render.com](https://community.render.com)
- Support: [https://render.com/support](https://render.com/support)

### Playwright MCP Issues

- GitHub Issues: [https://github.com/anbepa/playwright-mcp-server/issues](https://github.com/anbepa/playwright-mcp-server/issues)
- Playwright Docs: [https://playwright.dev](https://playwright.dev)

## Additional Resources

- [Render Documentation](https://render.com/docs)
- [Playwright Documentation](https://playwright.dev)
- [Model Context Protocol Specification](https://modelcontextprotocol.io)
- [Server-Sent Events Standard](https://html.spec.whatwg.org/multipage/server-sent-events.html)

---

**Last Updated**: December 2025
**Version**: 1.0.0
