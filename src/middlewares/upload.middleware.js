const path = require('path');
const fs = require('fs');
const multer = require('multer');
const ApiError = require('../utils/ApiError');

const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ts = Date.now();
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${ts}-${file.fieldname}-${safe}`);
  },
});

function fileFilter(_req, file, cb) {
  const allowedMimes = ['text/csv', 'application/vnd.ms-excel', 'application/octet-stream', 'text/plain'];
  const ext = path.extname(file.originalname).toLowerCase();
  if (ext !== '.csv' && !allowedMimes.includes(file.mimetype)) {
    return cb(new ApiError(400, `Unsupported file type for ${file.fieldname}: only .csv accepted`));
  }
  cb(null, true);
}

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 20 * 1024 * 1024 },
});

const reconcileUpload = upload.fields([
  { name: 'userFile', maxCount: 1 },
  { name: 'exchangeFile', maxCount: 1 },
]);

module.exports = { upload, reconcileUpload, UPLOAD_DIR };
