const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { reconcileUpload } = require('../middlewares/upload.middleware');
const ctrl = require('../controllers/reconciliation.controller');

const router = Router();

router.get('/health', ctrl.getHealth);
router.post('/reconcile', reconcileUpload, asyncHandler(ctrl.postReconcile));
router.get('/report/:runId', asyncHandler(ctrl.getReport));
router.get('/report/:runId/summary', asyncHandler(ctrl.getSummary));
router.get('/report/:runId/unmatched', asyncHandler(ctrl.getUnmatchedReport));

module.exports = router;
