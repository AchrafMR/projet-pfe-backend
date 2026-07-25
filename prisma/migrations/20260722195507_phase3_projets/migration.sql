-- CreateEnum
CREATE TYPE "TypeProjet" AS ENUM ('pfe', 'stage');

-- CreateEnum
CREATE TYPE "StatutProjet" AS ENUM ('soumis', 'valide', 'rejete');

-- CreateEnum
CREATE TYPE "StatutAnalyseIA" AS ENUM ('en_attente', 'terminee', 'echouee');

-- CreateTable
CREATE TABLE "projets" (
    "id" TEXT NOT NULL,
    "etudiantId" TEXT NOT NULL,
    "encadrantId" TEXT NOT NULL,
    "anneeAcademique" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "type" "TypeProjet" NOT NULL,
    "statut" "StatutProjet" NOT NULL DEFAULT 'soumis',
    "statutAnalyseIA" "StatutAnalyseIA" NOT NULL DEFAULT 'en_attente',
    "scoreFaisabiliteIA" DOUBLE PRECISION,
    "feedbackFaisabiliteIA" TEXT,
    "commentaireEncadrant" TEXT,
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dateMiseAJour" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "projets_encadrantId_statut_idx" ON "projets"("encadrantId", "statut");

-- CreateIndex
CREATE UNIQUE INDEX "projets_etudiantId_anneeAcademique_key" ON "projets"("etudiantId", "anneeAcademique");

-- AddForeignKey
ALTER TABLE "projets" ADD CONSTRAINT "projets_etudiantId_fkey" FOREIGN KEY ("etudiantId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projets" ADD CONSTRAINT "projets_encadrantId_fkey" FOREIGN KEY ("encadrantId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
