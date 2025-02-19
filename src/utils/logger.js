const colors = {
    reset: "\x1b[0m",
    bright: "\x1b[1m",
    red: "\x1b[31m",
    green: "\x1b[32m",
    yellow: "\x1b[33m",
    blue: "\x1b[34m",
    cyan: "\x1b[36m"
};

const getTimestamp = () => {
    return new Date().toISOString().replace('T', ' ').substr(0, 19);
};

const logger = {
    info: (message) => {
        console.log(`${colors.blue}[${getTimestamp()}] INFO:${colors.reset}`, message);
    },
    success: (message) => {
        console.log(`${colors.green}[${getTimestamp()}] SUCCESS:${colors.reset}`, message);
    },
    warn: (message) => {
        console.log(`${colors.yellow}[${getTimestamp()}] WARNING:${colors.reset}`, message);
    },
    error: (message, error) => {
        console.error(`${colors.red}[${getTimestamp()}] ERROR:${colors.reset}`, message);
        if (error) console.error(colors.red, error, colors.reset);
    },
    db: (message) => {
        console.log(`${colors.cyan}[${getTimestamp()}] DATABASE:${colors.reset}`, message);
    },
    request: (req) => {
        console.log(
            `${colors.bright}[${getTimestamp()}] ${req.method}:${colors.reset}`,
            `${req.url} from ${req.ip}`
        );
    }
};

module.exports = logger;
