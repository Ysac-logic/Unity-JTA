-- Auditoria de produção: índices para consultas frequentes e chaves estrangeiras sem índice.
-- Somente CREATE INDEX: não altera nem apaga dados.

-- CreateIndex
CREATE INDEX "Invoice_studentId_dueDate_idx" ON "Invoice"("studentId", "dueDate");

-- CreateIndex
CREATE INDEX "Invoice_gatewayChargeId_idx" ON "Invoice"("gatewayChargeId");

-- CreateIndex
CREATE INDEX "Payment_invoiceId_idx" ON "Payment"("invoiceId");

-- CreateIndex
CREATE INDEX "Note_studentId_createdAt_idx" ON "Note"("studentId", "createdAt");

-- CreateIndex
CREATE INDEX "SetLog_sessionId_idx" ON "SetLog"("sessionId");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE INDEX "ActivityLog_actorId_createdAt_idx" ON "ActivityLog"("actorId", "createdAt");
