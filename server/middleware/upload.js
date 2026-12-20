const fs = require('fs');
const path = require('path');
const multer = require('multer');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB per image
const MAX_FILES = 5;
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png'];

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  // Unique name: timestamp + random number + the original extension
  filename: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${extension}`);
  },
});

function fileFilter(req, file, cb) {
  if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    return cb(null, true);
  }
  cb(new Error('Only JPEG and PNG images are allowed'));
}

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
});

function uploadImages(req, res, next) {
  upload.array('images', MAX_FILES)(req, res, (error) => {
    if (!error) {
      return next();
    }

    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'Each image must be 5 MB or smaller' });
    }
    if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ message: `You can upload up to ${MAX_FILES} images` });
    }
    return res.status(400).json({ message: error.message });
  });
}

async function deleteUploadedFiles(files) {
  if (!files || files.length === 0) {
    return;
  }
  await Promise.all(files.map((file) => fs.promises.unlink(file.path).catch(() => {})));
}

module.exports = { uploadImages, deleteUploadedFiles, UPLOAD_DIR };
