#!/usr/bin/env node
/**
 * HTTP/SSE Transport wrapper for Playwright MCP Server
 * This enables the MCP server to be deployed on cloud platforms like Render
 * that require HTTP endpoints instead of stdio transport.
 */

const http = require('http');
const { spawn } = require('child_process');
const path = require('path');

const PORT = process.env.PORT || 3000;
const CLI_PATH = path.join(__dirname, 'cli.js');

// Store active MCP processes
const sessions = new Map();

// Create HTTP server
const server = http.createServer(async (req, res) => {
  // Enable CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  // Health check endpoint
  if (req.url === '/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      transport: 'http',
      endpoint: '/mcp'
    }));
    return;
  }

  // MCP endpoint with SSE support
  if (req.url === '/mcp' || req.url.startsWith('/mcp/')) {
    if (req.method === 'GET') {
      // SSE endpoint for streaming
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
      });

      const sessionId = Date.now().toString();
      const mcpProcess = spawn('node', [CLI_PATH], {
        stdio: ['pipe', 'pipe', 'pipe']
      });

      sessions.set(sessionId, mcpProcess);

      // Send initial connection message
      res.write(`data: ${JSON.stringify({ type: 'connected', sessionId })}\n\n`);

      // Forward stdout from MCP process to SSE
      mcpProcess.stdout.on('data', (data) => {
        const lines = data.toString().split('\n').filter(line => line.trim());
        lines.forEach(line => {
          try {
            const message = JSON.parse(line);
            res.write(`data: ${JSON.stringify(message)}\n\n`);
          } catch (e) {
            // If not JSON, send as plain message
            res.write(`data: ${JSON.stringify({ type: 'message', content: line })}\n\n`);
          }
        });
      });

      mcpProcess.stderr.on('data', (data) => {
        console.error('MCP Error:', data.toString());
        res.write(`data: ${JSON.stringify({ type: 'error', message: data.toString() })}\n\n`);
      });

      mcpProcess.on('close', (code) => {
        sessions.delete(sessionId);
        res.write(`data: ${JSON.stringify({ type: 'closed', code })}\n\n`);
        res.end();
      });

      req.on('close', () => {
        if (sessions.has(sessionId)) {
          const process = sessions.get(sessionId);
          process.kill();
          sessions.delete(sessionId);
        }
      });

    } else if (req.method === 'POST') {
      // JSON-RPC endpoint
      let body = '';
      req.on('data', chunk => {
        body += chunk.toString();
      });

      req.on('end', async () => {
        try {
          const request = JSON.parse(body);
          
          // Create a temporary MCP process for this request
          const mcpProcess = spawn('node', [CLI_PATH], {
            stdio: ['pipe', 'pipe', 'pipe']
          });

          let responseData = '';
          let errorData = '';

          mcpProcess.stdout.on('data', (data) => {
            responseData += data.toString();
          });

          mcpProcess.stderr.on('data', (data) => {
            errorData += data.toString();
          });

          mcpProcess.on('close', (code) => {
            if (code === 0 && responseData) {
              try {
                const response = JSON.parse(responseData.trim());
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(response));
              } catch (e) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ result: responseData.trim() }));
              }
            } else {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ 
                error: 'MCP process failed', 
                code, 
                stderr: errorData 
              }));
            }
          });

          // Send request to MCP process
          mcpProcess.stdin.write(JSON.stringify(request) + '\n');
          mcpProcess.stdin.end();

        } catch (error) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ 
            error: 'Invalid JSON request', 
            message: error.message 
          }));
        }
      });
    } else {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Method not allowed' }));
    }
    return;
  }

  // Root endpoint - API documentation
  if (req.url === '/' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      name: 'Playwright MCP Server',
      version: require('./package.json').version,
      endpoints: {
        health: 'GET /health',
        mcp_sse: 'GET /mcp (Server-Sent Events)',
        mcp_jsonrpc: 'POST /mcp (JSON-RPC)'
      },
      documentation: 'https://github.com/anbepa/playwright-mcp-server'
    }, null, 2));
    return;
  }

  // 404 for all other routes
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  
  // Close all active sessions
  for (const [sessionId, process] of sessions) {
    process.kill();
  }
  sessions.clear();
  
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully');
  
  // Close all active sessions
  for (const [sessionId, process] of sessions) {
    process.kill();
  }
  sessions.clear();
  
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

// Start server
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Playwright MCP HTTP Server listening on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
  console.log(`MCP SSE endpoint: http://localhost:${PORT}/mcp`);
  console.log(`MCP JSON-RPC endpoint: POST http://localhost:${PORT}/mcp`);
});

// Error handling
server.on('error', (error) => {
  console.error('Server error:', error);
  process.exit(1);
});
