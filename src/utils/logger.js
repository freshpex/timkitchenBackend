const colors = {
    reset: '\x1b[0m',
    red: '\x1b[31m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    blue: '\x1b[34m',
    gray: '\x1b[90m'
};

const logger = {
    info: (message) => console.log(`${colors.blue}[INFO]${colors.reset} ${message}`),
    success: (message) => console.log(`${colors.green}[SUCCESS]${colors.reset} ${message}`),
    warn: (message) => console.log(`${colors.yellow}[WARN]${colors.reset} ${message}`),
    error: (message, error) => console.error(`${colors.red}[ERROR]${colors.reset} ${message}`, error || ''),
    db: (message) => console.log(`${colors.gray}[DB]${colors.reset} ${message}`),
    request: (req) => {
        console.log(`${colors.blue}[REQUEST]${colors.reset} ${req.method} ${req.url}`);
    }
};

module.exports = logger;
