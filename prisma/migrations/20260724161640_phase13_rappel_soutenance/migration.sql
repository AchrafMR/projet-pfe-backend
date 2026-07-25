-- AlterTable
ALTER TABLE "soutenances" ADD COLUMN     "rappelEnvoye" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "soutenances_statut_rappelEnvoye_dateHeure_idx" ON "soutenances"("statut", "rappelEnvoye", "dateHeure");
