-- CreateEnum
CREATE TYPE "StatutSoutenance" AS ENUM ('planifiee', 'terminee', 'annulee');

-- CreateEnum
CREATE TYPE "StatutNote" AS ENUM ('proposee', 'validee', 'rejetee');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TypeNotification" ADD VALUE 'note_rejetee';
ALTER TYPE "TypeNotification" ADD VALUE 'soutenance_planifiee';

-- CreateTable
CREATE TABLE "soutenances" (
    "id" TEXT NOT NULL,
    "projetId" TEXT NOT NULL,
    "dateHeure" TIMESTAMP(3) NOT NULL,
    "dureeMinutes" INTEGER NOT NULL DEFAULT 60,
    "salle" TEXT,
    "statut" "StatutSoutenance" NOT NULL DEFAULT 'planifiee',
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "soutenances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membres_jury" (
    "id" TEXT NOT NULL,
    "soutenanceId" TEXT NOT NULL,
    "utilisateurId" TEXT NOT NULL,
    "role" TEXT,

    CONSTRAINT "membres_jury_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notes" (
    "id" TEXT NOT NULL,
    "projetId" TEXT NOT NULL,
    "noteRapport" DOUBLE PRECISION,
    "noteSoutenance" DOUBLE PRECISION,
    "noteCode" DOUBLE PRECISION,
    "noteFinale" DOUBLE PRECISION,
    "commentaireEncadrant" TEXT,
    "commentaireAdmin" TEXT,
    "statut" "StatutNote" NOT NULL DEFAULT 'proposee',
    "dateProposition" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dateValidation" TIMESTAMP(3),

    CONSTRAINT "notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "soutenances_projetId_key" ON "soutenances"("projetId");

-- CreateIndex
CREATE INDEX "soutenances_dateHeure_idx" ON "soutenances"("dateHeure");

-- CreateIndex
CREATE INDEX "membres_jury_utilisateurId_idx" ON "membres_jury"("utilisateurId");

-- CreateIndex
CREATE UNIQUE INDEX "membres_jury_soutenanceId_utilisateurId_key" ON "membres_jury"("soutenanceId", "utilisateurId");

-- CreateIndex
CREATE UNIQUE INDEX "notes_projetId_key" ON "notes"("projetId");

-- AddForeignKey
ALTER TABLE "soutenances" ADD CONSTRAINT "soutenances_projetId_fkey" FOREIGN KEY ("projetId") REFERENCES "projets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membres_jury" ADD CONSTRAINT "membres_jury_soutenanceId_fkey" FOREIGN KEY ("soutenanceId") REFERENCES "soutenances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membres_jury" ADD CONSTRAINT "membres_jury_utilisateurId_fkey" FOREIGN KEY ("utilisateurId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notes" ADD CONSTRAINT "notes_projetId_fkey" FOREIGN KEY ("projetId") REFERENCES "projets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
