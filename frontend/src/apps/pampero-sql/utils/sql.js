// Utilidades SQL de Pampero SQL, portadas de public/app.js del upstream
// (websql@b712597, de Jorge Insfran) sin cambios de comportamiento: palabras
// clave y funciones del autocompletado, comillas de identificadores y tablas
// en uso (FROM/JOIN) para sugerir columnas.

// Dialect-specific keyword/function lists
export const KEYWORDS = {
  common: [
    { label: 'SELECT', detail: 'SQL' }, { label: 'FROM', detail: 'SQL' },
    { label: 'WHERE', detail: 'SQL' }, { label: 'AND', detail: 'SQL' },
    { label: 'OR', detail: 'SQL' }, { label: 'NOT', detail: 'SQL' },
    { label: 'NULL', detail: 'SQL' }, { label: 'IS NULL', detail: 'SQL' },
    { label: 'IS NOT NULL', detail: 'SQL' }, { label: 'AS', detail: 'SQL' },
    { label: 'DISTINCT', detail: 'SQL' }, { label: 'IN', detail: 'SQL' },
    { label: 'NOT IN', detail: 'SQL' }, { label: 'LIKE', detail: 'SQL' },
    { label: 'BETWEEN', detail: 'SQL' }, { label: 'EXISTS', detail: 'SQL' },
    { label: 'JOIN', detail: 'SQL' }, { label: 'INNER JOIN', detail: 'SQL' },
    { label: 'LEFT JOIN', detail: 'SQL' }, { label: 'RIGHT JOIN', detail: 'SQL' },
    { label: 'FULL OUTER JOIN', detail: 'SQL' }, { label: 'CROSS JOIN', detail: 'SQL' },
    { label: 'ON', detail: 'SQL' }, { label: 'GROUP BY', detail: 'SQL' },
    { label: 'ORDER BY', detail: 'SQL' }, { label: 'HAVING', detail: 'SQL' },
    { label: 'UNION', detail: 'SQL' }, { label: 'UNION ALL', detail: 'SQL' },
    { label: 'INTERSECT', detail: 'SQL' }, { label: 'EXCEPT', detail: 'SQL' },
    { label: 'ASC', detail: 'SQL' }, { label: 'DESC', detail: 'SQL' },
    { label: 'CASE', detail: 'SQL', snippet: 'CASE\n\tWHEN ${1:condicion} THEN ${2:valor}\n\tELSE ${3:valor}\nEND' },
    { label: 'WHEN', detail: 'SQL' }, { label: 'THEN', detail: 'SQL' },
    { label: 'ELSE', detail: 'SQL' }, { label: 'END', detail: 'SQL' },
    { label: 'INSERT INTO', detail: 'SQL' }, { label: 'UPDATE', detail: 'SQL' },
    { label: 'DELETE FROM', detail: 'SQL' }, { label: 'CREATE TABLE', detail: 'SQL' },
    { label: 'ALTER TABLE', detail: 'SQL' }, { label: 'DROP TABLE', detail: 'SQL' },
    { label: 'TRUNCATE TABLE', detail: 'SQL' }, { label: 'BEGIN', detail: 'SQL' },
    { label: 'COMMIT', detail: 'SQL' }, { label: 'ROLLBACK', detail: 'SQL' },
    // Aggregate functions
    { label: 'COUNT', detail: 'función', snippet: 'COUNT(${1:*})' },
    { label: 'SUM', detail: 'función', snippet: 'SUM(${1:columna})' },
    { label: 'AVG', detail: 'función', snippet: 'AVG(${1:columna})' },
    { label: 'MIN', detail: 'función', snippet: 'MIN(${1:columna})' },
    { label: 'MAX', detail: 'función', snippet: 'MAX(${1:columna})' },
    { label: 'COALESCE', detail: 'función', snippet: 'COALESCE(${1:expr}, ${2:alternativa})' },
    { label: 'NULLIF', detail: 'función', snippet: 'NULLIF(${1:expr1}, ${2:expr2})' },
    { label: 'CAST', detail: 'función', snippet: 'CAST(${1:expr} AS ${2:tipo})' },
    // Window functions
    { label: 'ROW_NUMBER', detail: 'ventana', snippet: 'ROW_NUMBER() OVER (${1:ORDER BY columna})' },
    { label: 'RANK', detail: 'ventana', snippet: 'RANK() OVER (${1:ORDER BY columna})' },
    { label: 'DENSE_RANK', detail: 'ventana', snippet: 'DENSE_RANK() OVER (${1:ORDER BY columna})' },
    { label: 'OVER', detail: 'SQL' }, { label: 'PARTITION BY', detail: 'SQL' },
    { label: 'LAG', detail: 'ventana', snippet: 'LAG(${1:columna}, ${2:1}) OVER (${3:ORDER BY columna})' },
    { label: 'LEAD', detail: 'ventana', snippet: 'LEAD(${1:columna}, ${2:1}) OVER (${3:ORDER BY columna})' },
  ],
  sqlserver: [
    { label: 'TOP', detail: 'SQL Server', snippet: 'TOP (${1:n})' },
    { label: 'NOLOCK', detail: 'SQL Server hint' },
    { label: 'WITH (NOLOCK)', detail: 'SQL Server hint' },
    { label: 'OUTPUT', detail: 'SQL Server' },
    { label: 'OPTION (RECOMPILE)', detail: 'SQL Server hint' },
    { label: 'MERGE', detail: 'SQL Server' },
    // Date functions
    { label: 'GETDATE', detail: 'SQL Server · fecha actual', snippet: 'GETDATE()' },
    { label: 'GETUTCDATE', detail: 'SQL Server · fecha UTC', snippet: 'GETUTCDATE()' },
    { label: 'SYSDATETIME', detail: 'SQL Server · fecha de alta precisión', snippet: 'SYSDATETIME()' },
    { label: 'DATEADD', detail: 'SQL Server', snippet: 'DATEADD(${1:day}, ${2:n}, ${3:fecha})' },
    { label: 'DATEDIFF', detail: 'SQL Server', snippet: 'DATEDIFF(${1:day}, ${2:inicio}, ${3:fin})' },
    { label: 'DATENAME', detail: 'SQL Server', snippet: 'DATENAME(${1:part}, ${2:fecha})' },
    { label: 'DATEPART', detail: 'SQL Server', snippet: 'DATEPART(${1:part}, ${2:fecha})' },
    { label: 'FORMAT', detail: 'SQL Server', snippet: "FORMAT(${1:valor}, '${2:formato}')" },
    // String/conversion
    { label: 'ISNULL', detail: 'SQL Server', snippet: 'ISNULL(${1:expr}, ${2:alternativa})' },
    { label: 'CONVERT', detail: 'SQL Server', snippet: 'CONVERT(${1:tipo}, ${2:expr})' },
    { label: 'TRY_CAST', detail: 'SQL Server', snippet: 'TRY_CAST(${1:expr} AS ${2:tipo})' },
    { label: 'TRY_CONVERT', detail: 'SQL Server', snippet: 'TRY_CONVERT(${1:tipo}, ${2:expr})' },
    { label: 'IIF', detail: 'SQL Server', snippet: 'IIF(${1:condicion}, ${2:verdadero}, ${3:falso})' },
    { label: 'CHOOSE', detail: 'SQL Server', snippet: 'CHOOSE(${1:indice}, ${2:val1}, ${3:val2})' },
    { label: 'STRING_AGG', detail: 'SQL Server 2017+', snippet: "STRING_AGG(${1:columna}, '${2:,}')" },
    { label: 'TRIM', detail: 'función', snippet: 'TRIM(${1:expr})' },
    { label: 'LEN', detail: 'SQL Server', snippet: 'LEN(${1:expr})' },
    { label: 'SUBSTRING', detail: 'SQL Server', snippet: 'SUBSTRING(${1:expr}, ${2:inicio}, ${3:largo})' },
    { label: 'REPLACE', detail: 'función', snippet: 'REPLACE(${1:expr}, ${2:buscar}, ${3:reemplazar})' },
    { label: 'UPPER', detail: 'función', snippet: 'UPPER(${1:expr})' },
    { label: 'LOWER', detail: 'función', snippet: 'LOWER(${1:expr})' },
    // System variables
    { label: '@@VERSION', detail: 'SQL Server · versión del motor' },
    { label: '@@ROWCOUNT', detail: 'SQL Server · filas afectadas' },
    { label: '@@ERROR', detail: 'SQL Server · último error' },
    { label: '@@IDENTITY', detail: 'SQL Server · último identity' },
    { label: '@@SPID', detail: 'SQL Server · session ID' },
    // System objects
    { label: 'sys.tables', detail: 'SQL Server · tablas' },
    { label: 'sys.columns', detail: 'SQL Server · columnas' },
    { label: 'sys.objects', detail: 'SQL Server · objetos' },
    { label: 'sys.indexes', detail: 'SQL Server · índices' },
    { label: 'sys.schemas', detail: 'SQL Server · esquemas' },
    { label: 'INFORMATION_SCHEMA.TABLES', detail: 'SQL Server / estándar' },
    { label: 'INFORMATION_SCHEMA.COLUMNS', detail: 'SQL Server / estándar' },
    // Types
    { label: 'NVARCHAR', detail: 'tipo SQL Server', snippet: 'NVARCHAR(${1:255})' },
    { label: 'VARCHAR', detail: 'tipo', snippet: 'VARCHAR(${1:255})' },
    { label: 'DATETIME2', detail: 'tipo SQL Server' },
    { label: 'DATETIMEOFFSET', detail: 'tipo SQL Server' },
    { label: 'UNIQUEIDENTIFIER', detail: 'tipo SQL Server (GUID)' },
    { label: 'MONEY', detail: 'tipo SQL Server' },
    { label: 'BIT', detail: 'tipo SQL Server' },
    { label: 'INT', detail: 'tipo' }, { label: 'BIGINT', detail: 'tipo' },
    { label: 'SMALLINT', detail: 'tipo' }, { label: 'TINYINT', detail: 'tipo' },
    { label: 'DECIMAL', detail: 'tipo', snippet: 'DECIMAL(${1:18},${2:2})' },
    { label: 'FLOAT', detail: 'tipo' }, { label: 'REAL', detail: 'tipo' },
  ],
  mysql: [
    { label: 'LIMIT', detail: 'MySQL', snippet: 'LIMIT ${1:10}' },
    { label: 'OFFSET', detail: 'MySQL', snippet: 'OFFSET ${1:0}' },
    { label: 'ON DUPLICATE KEY UPDATE', detail: 'MySQL' },
    { label: 'REPLACE INTO', detail: 'MySQL' },
    { label: 'SHOW TABLES', detail: 'MySQL' },
    { label: 'SHOW DATABASES', detail: 'MySQL' },
    { label: 'SHOW COLUMNS FROM', detail: 'MySQL', snippet: 'SHOW COLUMNS FROM ${1:tabla}' },
    { label: 'DESCRIBE', detail: 'MySQL', snippet: 'DESCRIBE ${1:tabla}' },
    // Date functions
    { label: 'NOW', detail: 'MySQL · fecha y hora actual', snippet: 'NOW()' },
    { label: 'CURDATE', detail: 'MySQL · fecha actual', snippet: 'CURDATE()' },
    { label: 'CURTIME', detail: 'MySQL · hora actual', snippet: 'CURTIME()' },
    { label: 'DATE_FORMAT', detail: 'MySQL', snippet: "DATE_FORMAT(${1:fecha}, '${2:%Y-%m-%d}')" },
    { label: 'DATE_ADD', detail: 'MySQL', snippet: 'DATE_ADD(${1:fecha}, INTERVAL ${2:1} ${3:DAY})' },
    { label: 'DATE_SUB', detail: 'MySQL', snippet: 'DATE_SUB(${1:fecha}, INTERVAL ${2:1} ${3:DAY})' },
    { label: 'DATEDIFF', detail: 'MySQL', snippet: 'DATEDIFF(${1:fecha1}, ${2:fecha2})' },
    { label: 'UNIX_TIMESTAMP', detail: 'MySQL', snippet: 'UNIX_TIMESTAMP(${1:fecha})' },
    { label: 'FROM_UNIXTIME', detail: 'MySQL', snippet: 'FROM_UNIXTIME(${1:timestamp})' },
    { label: 'STR_TO_DATE', detail: 'MySQL', snippet: "STR_TO_DATE('${1:texto}', '${2:%Y-%m-%d}')" },
    // String/conditional
    { label: 'IFNULL', detail: 'MySQL', snippet: 'IFNULL(${1:expr}, ${2:alternativa})' },
    { label: 'IF', detail: 'MySQL', snippet: 'IF(${1:condicion}, ${2:verdadero}, ${3:falso})' },
    { label: 'CONCAT', detail: 'MySQL', snippet: 'CONCAT(${1:expr1}, ${2:expr2})' },
    { label: 'GROUP_CONCAT', detail: 'MySQL', snippet: "GROUP_CONCAT(${1:columna} SEPARATOR '${2:,}')" },
    { label: 'LENGTH', detail: 'MySQL', snippet: 'LENGTH(${1:expr})' },
    { label: 'CHAR_LENGTH', detail: 'MySQL', snippet: 'CHAR_LENGTH(${1:expr})' },
    { label: 'SUBSTRING', detail: 'MySQL', snippet: 'SUBSTRING(${1:expr}, ${2:inicio}, ${3:largo})' },
    { label: 'REPLACE', detail: 'función', snippet: 'REPLACE(${1:expr}, ${2:buscar}, ${3:reemplazar})' },
    { label: 'UPPER', detail: 'función', snippet: 'UPPER(${1:expr})' },
    { label: 'LOWER', detail: 'función', snippet: 'LOWER(${1:expr})' },
    { label: 'TRIM', detail: 'función', snippet: 'TRIM(${1:expr})' },
    { label: 'VERSION', detail: 'MySQL · versión del motor', snippet: 'VERSION()' },
    // System
    { label: 'information_schema.tables', detail: 'MySQL · catálogo de tablas' },
    { label: 'information_schema.columns', detail: 'MySQL · catálogo de columnas' },
    // Types
    { label: 'INT', detail: 'tipo' }, { label: 'BIGINT', detail: 'tipo' },
    { label: 'TINYINT', detail: 'tipo' }, { label: 'SMALLINT', detail: 'tipo' },
    { label: 'MEDIUMINT', detail: 'tipo' },
    { label: 'VARCHAR', detail: 'tipo', snippet: 'VARCHAR(${1:255})' },
    { label: 'TEXT', detail: 'tipo' }, { label: 'MEDIUMTEXT', detail: 'tipo' },
    { label: 'LONGTEXT', detail: 'tipo' }, { label: 'TINYTEXT', detail: 'tipo' },
    { label: 'DATETIME', detail: 'tipo' }, { label: 'TIMESTAMP', detail: 'tipo' },
    { label: 'DATE', detail: 'tipo' }, { label: 'TIME', detail: 'tipo' },
    { label: 'FLOAT', detail: 'tipo' }, { label: 'DOUBLE', detail: 'tipo' },
    { label: 'DECIMAL', detail: 'tipo', snippet: 'DECIMAL(${1:10},${2:2})' },
    { label: 'ENUM', detail: 'tipo MySQL', snippet: "ENUM('${1:val1}', '${2:val2}')" },
    { label: 'AUTO_INCREMENT', detail: 'MySQL · autoincremento' },
  ],
  postgresql: [
    { label: 'LIMIT', detail: 'PostgreSQL', snippet: 'LIMIT ${1:10}' },
    { label: 'OFFSET', detail: 'PostgreSQL', snippet: 'OFFSET ${1:0}' },
    { label: 'RETURNING', detail: 'PostgreSQL' },
    { label: 'ON CONFLICT', detail: 'PostgreSQL (upsert)', snippet: 'ON CONFLICT (${1:columna}) DO UPDATE SET ${2:col} = EXCLUDED.${2:col}' },
    { label: 'ON CONFLICT DO NOTHING', detail: 'PostgreSQL' },
    { label: 'DISTINCT ON', detail: 'PostgreSQL', snippet: 'DISTINCT ON (${1:columna})' },
    { label: 'ILIKE', detail: 'PostgreSQL · LIKE sin distinción may/min' },
    { label: 'SIMILAR TO', detail: 'PostgreSQL · regex SQL' },
    { label: 'ANY', detail: 'PostgreSQL', snippet: 'ANY(${1:array})' },
    { label: 'ALL', detail: 'PostgreSQL', snippet: 'ALL(${1:array})' },
    { label: 'FILTER', detail: 'PostgreSQL · filtro de agregado', snippet: 'FILTER (WHERE ${1:condicion})' },
    // Date functions
    { label: 'NOW', detail: 'PostgreSQL · fecha y hora actual', snippet: 'NOW()' },
    { label: 'CURRENT_DATE', detail: 'PostgreSQL · fecha actual' },
    { label: 'CURRENT_TIME', detail: 'PostgreSQL · hora actual' },
    { label: 'CURRENT_TIMESTAMP', detail: 'PostgreSQL · fecha y hora actual' },
    { label: 'DATE_TRUNC', detail: 'PostgreSQL', snippet: "DATE_TRUNC('${1:day}', ${2:fecha})" },
    { label: 'DATE_PART', detail: 'PostgreSQL', snippet: "DATE_PART('${1:year}', ${2:fecha})" },
    { label: 'EXTRACT', detail: 'PostgreSQL', snippet: 'EXTRACT(${1:year} FROM ${2:fecha})' },
    { label: 'AGE', detail: 'PostgreSQL', snippet: 'AGE(${1:timestamp}, ${2:timestamp})' },
    { label: 'TO_DATE', detail: 'PostgreSQL', snippet: "TO_DATE('${1:texto}', '${2:YYYY-MM-DD}')" },
    { label: 'TO_TIMESTAMP', detail: 'PostgreSQL', snippet: "TO_TIMESTAMP('${1:texto}', '${2:formato}')" },
    // Aggregate / array
    { label: 'ARRAY_AGG', detail: 'PostgreSQL', snippet: 'ARRAY_AGG(${1:columna})' },
    { label: 'STRING_AGG', detail: 'PostgreSQL', snippet: "STRING_AGG(${1:columna}, '${2:,}')" },
    { label: 'JSON_AGG', detail: 'PostgreSQL', snippet: 'JSON_AGG(${1:expr})' },
    { label: 'JSONB_AGG', detail: 'PostgreSQL', snippet: 'JSONB_AGG(${1:expr})' },
    { label: 'JSON_BUILD_OBJECT', detail: 'PostgreSQL', snippet: "JSON_BUILD_OBJECT('${1:clave}', ${2:valor})" },
    { label: 'GENERATE_SERIES', detail: 'PostgreSQL', snippet: 'GENERATE_SERIES(${1:inicio}, ${2:fin}, ${3:paso})' },
    { label: 'UNNEST', detail: 'PostgreSQL', snippet: 'UNNEST(${1:array})' },
    // String
    { label: 'CONCAT', detail: 'función', snippet: 'CONCAT(${1:expr1}, ${2:expr2})' },
    { label: 'LENGTH', detail: 'función', snippet: 'LENGTH(${1:expr})' },
    { label: 'SUBSTRING', detail: 'función', snippet: 'SUBSTRING(${1:expr} FROM ${2:inicio} FOR ${3:largo})' },
    { label: 'REPLACE', detail: 'función', snippet: 'REPLACE(${1:expr}, ${2:buscar}, ${3:reemplazar})' },
    { label: 'UPPER', detail: 'función', snippet: 'UPPER(${1:expr})' },
    { label: 'LOWER', detail: 'función', snippet: 'LOWER(${1:expr})' },
    { label: 'TRIM', detail: 'función', snippet: 'TRIM(${1:expr})' },
    { label: 'REGEXP_REPLACE', detail: 'PostgreSQL', snippet: "REGEXP_REPLACE(${1:expr}, '${2:patron}', '${3:reemplazo}')" },
    // System
    { label: 'pg_catalog.version', detail: 'PostgreSQL · versión', snippet: 'pg_catalog.version()' },
    { label: 'information_schema.tables', detail: 'PostgreSQL · catálogo de tablas' },
    { label: 'information_schema.columns', detail: 'PostgreSQL · catálogo de columnas' },
    { label: 'pg_catalog.pg_tables', detail: 'PostgreSQL · tablas del catálogo' },
    { label: 'pg_stat_user_tables', detail: 'PostgreSQL · estadísticas de tablas' },
    // Types
    { label: 'INTEGER', detail: 'tipo' }, { label: 'BIGINT', detail: 'tipo' },
    { label: 'SMALLINT', detail: 'tipo' },
    { label: 'SERIAL', detail: 'tipo PostgreSQL · autoincremento' },
    { label: 'BIGSERIAL', detail: 'tipo PostgreSQL · autoincremento grande' },
    { label: 'TEXT', detail: 'tipo PostgreSQL' },
    { label: 'VARCHAR', detail: 'tipo', snippet: 'VARCHAR(${1:255})' },
    { label: 'BOOLEAN', detail: 'tipo PostgreSQL' },
    { label: 'BYTEA', detail: 'tipo PostgreSQL · binario' },
    { label: 'JSONB', detail: 'tipo PostgreSQL · JSON binario' },
    { label: 'JSON', detail: 'tipo PostgreSQL' },
    { label: 'UUID', detail: 'tipo PostgreSQL' },
    { label: 'INET', detail: 'tipo PostgreSQL · dirección IP' },
    { label: 'INTERVAL', detail: 'tipo PostgreSQL' },
    { label: 'NUMERIC', detail: 'tipo', snippet: 'NUMERIC(${1:10},${2:2})' },
    { label: 'REAL', detail: 'tipo' }, { label: 'FLOAT', detail: 'tipo' },
    { label: 'DOUBLE PRECISION', detail: 'tipo PostgreSQL' },
    { label: 'TIMESTAMP', detail: 'tipo' },
    { label: 'TIMESTAMP WITH TIME ZONE', detail: 'tipo PostgreSQL' },
    { label: 'DATE', detail: 'tipo' }, { label: 'TIME', detail: 'tipo' },
  ]
};

export function getKeywordsForPlatform(platform) {
  return [...KEYWORDS.common, ...(KEYWORDS[platform] || [])];
}

export function splitSqlStatements(sql) {
  return String(sql)
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

// Reserved words that need quoting when used as identifiers (common subset).
const SQL_RESERVED = new Set([
  'select','from','where','join','on','group','order','by','having','distinct',
  'as','and','or','not','null','in','like','between','exists','case','when',
  'then','else','end','union','all','insert','update','delete','create','alter',
  'drop','table','index','view','into','set','values','with','over','partition',
  'rows','range','unbounded','preceding','following','current','row','top',
  'limit','offset','returning','merge','output','except','intersect','key',
  'primary','foreign','references','default','check','unique','constraint',
  'database','schema','column','columns','trigger','procedure','function',
  'begin','commit','rollback','transaction','declare','cursor','open','fetch',
  'close','deallocate','exec','execute','if','else','while','return','cast',
  'convert','coalesce','nullif','isnull','count','sum','avg','min','max',
  'user','name','date','time','year','month','day','hour','minute','second',
  'status','type','value','values','level','position','length','replace',
  'read','write','global','local','identity','password','role','grant','revoke',
]);

export function needsQuoting(name) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) return true;
  return SQL_RESERVED.has(name.toLowerCase());
}

export function quoteIdentifier(name, platform) {
  if (!needsQuoting(name)) return name;
  if (platform === 'mysql') return '`' + name + '`';
  if (platform === 'postgresql') return '"' + name + '"';
  return '[' + name + ']'; // sqlserver (and fallback)
}

// Extracts tables and aliases referenced in FROM/JOIN clauses.
// Returns a Map: lowercase(alias or name) -> canonical table name in the schema.
export function extractTablesInScope(sql, schemaTables) {
  const tablesByLower = new Map();
  if (schemaTables) {
    for (const t of schemaTables) tablesByLower.set(t.name.toLowerCase(), t);
  }

  const result = new Map(); // key: alias/name lowercased, value: schema table object
  const pattern = /(?:FROM|JOIN)\s+([\w.\[\]"`]+)(?:\s+(?:AS\s+)?([\w]+))?/gi;
  let match;
  while ((match = pattern.exec(sql)) !== null) {
    const rawName = match[1].replace(/[`"[\]]/g, '').split('.').pop();
    const alias = match[2] ? match[2].replace(/[`"[\]]/g, '') : null;
    const tableObj = tablesByLower.get(rawName.toLowerCase());
    if (tableObj) {
      result.set(rawName.toLowerCase(), tableObj);
      if (alias) result.set(alias.toLowerCase(), tableObj);
    }
  }
  return result;
}

export function normalizeDifficulty(dificultad) {
  const value = String(dificultad || '').toLowerCase();
  if (value.startsWith('b')) return 'basica';
  if (value.startsWith('m')) return 'media';
  return 'avanzada';
}
