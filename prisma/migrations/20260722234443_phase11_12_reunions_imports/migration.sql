-- CreateEnum
CREATE TYPE "StatutReunion" AS ENUM ('planifiee', 'terminee', 'annulee');

-- CreateTable
CREATE TABLE "reunions" (
    "id" TEXT NOT NULL,
    "projetId" TEXT NOT NULL,
    "creePar" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "lienVisio" TEXT NOT NULL,
    "dateHeure" TIMESTAMP(3) NOT NULL,
    "statut" "StatutReunion" NOT NULL DEFAULT 'planifiee',
    "rappelEnvoye" BOOLEAN NOT NULL DEFAULT false,
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reunions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "imports_historique" (
    "id" TEXT NOT NULL,
    "effectuePar" TEXT NOT NULL,
    "nomFichier" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "nombreSucces" INTEGER NOT NULL,
    "nombreErreurs" INTEGER NOT NULL,
    "detailErreurs" JSONB,
    "dateImport" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "imports_historique_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reunions_projetId_dateHeure_idx" ON "reunions"("projetId", "dateHeure");

-- CreateIndex
CREATE INDEX "reunions_statut_rappelEnvoye_dateHeure_idx" ON "reunions"("statut", "rappelEnvoye", "dateHeure");

-- CreateIndex
CREATE INDEX "imports_historique_dateImport_idx" ON "imports_historique"("dateImport");

-- AddForeignKey
ALTER TABLE "reunions" ADD CONSTRAINT "reunions_projetId_fkey" FOREIGN KEY ("projetId") REFERENCES "projets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reunions" ADD CONSTRAINT "reunions_creePar_fkey" FOREIGN KEY ("creePar") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "imports_historique" ADD CONSTRAINT "imports_historique_effectuePar_fkey" FOREIGN KEY ("effectuePar") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
