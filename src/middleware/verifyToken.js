const jwt = require('jsonwebtoken');

const verifyToken = (req, res, next) => {
  const token = req.cookies?.token;
  
  if (!token) {
    return res.status(401).json({ message: "unauthorized access" });
  }

  jwt.verify(token, process.env.DB_ACCESS_SECRET_TOKEN, (err, decoded) => {
    if (err) {
      return res.status(401).json({ message: "unauthorized access" });
    }
    req.user = decoded;
    next();
  });
};

module.exports = verifyToken;
