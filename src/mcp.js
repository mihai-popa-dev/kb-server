const { getDb } = require('./database');

function setupMCP(app) {

    // MCP endpoint — lists available tools
    app.get('/mcp', (req, res) => {
        res.json({
            name: 'kb-server',
            version: '1.0.0',
            tools: [
                {
                    name: 'kb_search',
                    description: 'Search the knowledge base using full-text search',
                    inputSchema: {
                        type: 'object',
                        properties: {
                          query: { type: 'string', description: 'Search query' },
                          namespace: { type: 'string', description: 'Namespace to search in (default: all)' },
                          limit: { type: 'number', description: 'Max results (default: 5)' }
                        },
                        required: ['query']
                    }
                },
                {
                    name: 'kb_list',
                    description: 'List documents in the knowledge base',
                    inputSchema: {
                        type: 'object',
                        properties: {
                        namespace: { type: 'string', description: 'Filter by namespace' },
                        tier: { type: 'string', description: 'Filter by tier: hot, warm, cold' },
                        limit: { type: 'number', description: 'Max results (default: 20)' }
                        }
                    }
                },
                {
                    name: 'kb_read',
                    description: 'Read a specific document by ID',
                    inputSchema: {
                        type: 'object',
                        properties: {
                        id: { type: 'number', description: 'Document ID' }
                        },
                        required: ['id']
                    }
                },
                {
                    name: 'kb_ingest',
                    description: 'Add a new document to the knowledge base',
                    inputSchema: {
                        type: 'object',
                        properties: {
                        title: { type: 'string', description: 'Document title' },
                        content: { type: 'string', description: 'Document content' },
                        source: { type: 'string', description: 'Where this came from' },
                        namespace: { type: 'string', description: 'Namespace (default: shared)' },
                        tier: { type: 'string', description: 'hot, warm, or cold (default: cold)' },
                        tags: { type: 'array', description: 'Tags for categorization' }
                        },
                        required: ['title', 'content']
                    }
                }
            ]
        });
    });

    // MCP tool execution endpoint
    app.post('/mcp/call', (req, res) => {
        const { tool, input } = req.body;
        try {
            switch (tool) {
                case 'kb_search':
                    return res.json(kbSearch(input));
                case 'kb_list':
                    return res.json(kbList(input));
                case 'kb_read':
                    return res.json(kbRead(input));
                case 'kb_ingest':
                    return res.json(kbIngest(input));
                default:
                    return res.status(400).json({ error: `Unknown tool: ${tool}` });
            }
        } catch(err) {
            return res.status(500).json({ error: err.message });
        }
    });
}

function kbSearch({ query, namespace, limit = 5}) {

    if (!query || !String(query).trim()) return { results: [], count: 0 };
    
    const db = getDb();

    let sql = `
    SELECT
        d.id,
        d.title,
        d.source,
        d.namespace,
        d.tier,
        d.tags,
        d.created_at,
        snippet(documents_fts, 1, '<mark>', '</mark>', '...', 32) as snippet,
        bm25(documents_fts) as rank
    FROM documents_fts
    JOIN documents d ON d.id = documents_fts.rowid
    WHERE documents_fts MATCH ?
    `;

    const params = [toFtsPhrase(query)];

    if(namespace) {
        sql += ` AND d.namespace = ?`;
        params.push(namespace);
    }

    sql += ` ORDER BY rank LIMIT ?`;
    params.push(limit);

    const results = db.prepare(sql).all(...params);
    return { results, count: results.length };
}

function kbList({ namespace, tier, limit = 20}) {
    const db = getDb();

    let sql = `SELECT id, title, source, namespace, tier, tags, created_at FROM documents WHERE 1=1`;
    const params = [];

    if(namespace) {
        sql += ` AND namespace = ?`;
        params.push(namespace);
    }

    if(tier) {
        sql += ` AND tier = ?`;
        params.push(tier);
    }

    sql += ` ORDER BY updated_at DESC LIMIT ?`;
    params.push(limit);

    const results = db.prepare(sql).all(...params);
    return { results, count: results.length };
}

function kbRead({ id }) {
    const db = getDb();
    const doc = db.prepare(`SELECT * FROM documents WHERE id = ?`).get(id);
    if (!doc) return { error: `Document ${id} not found!` };
    return { document: doc };
}

function kbIngest({title, content, source = '', namespace = 'shared', tier = 'cold', tags = [] }) {
    const db = getDb();
    const result = db.prepare(`
        INSERT INTO documents (title, content, source, namespace, tier, tags)
        VALUES (?, ?, ?, ?, ?, ?)
        `).run(title, content, source, namespace, tier, JSON.stringify(tags));
    return {
        success: true,
        id: result.lastInsertRowid,
        message: `Document "${title}" loaded successfully`
    };
}

    function toFtsPhrase(query) {
        return String(query)
            .split(/\s+/)
            .filter(Boolean)
            .map(t => '"' + t.replace(/"/g, '""') + '"')
            .join(' ');
    }

module.exports = { setupMCP };
