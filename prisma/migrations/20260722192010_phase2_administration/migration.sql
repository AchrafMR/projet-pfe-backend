-- CreateTable
CREATE TABLE "filieres" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "description" TEXT,
    "estActive" BOOLEAN NOT NULL DEFAULT true,
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "filieres_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "classes" (
    "id" TEXT NOT NULL,
    "filiereId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "anneeAcademique" TEXT NOT NULL,
    "estActive" BOOLEAN NOT NULL DEFAULT true,
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inscriptions" (
    "id" TEXT NOT NULL,
    "etudiantId" TEXT NOT NULL,
    "classeId" TEXT NOT NULL,
    "anneeAcademique" TEXT NOT NULL,
    "estActive" BOOLEAN NOT NULL DEFAULT true,
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "affectations" (
    "id" TEXT NOT NULL,
    "etudiantId" TEXT NOT NULL,
    "encadrantId" TEXT NOT NULL,
    "anneeAcademique" TEXT NOT NULL,
    "estActive" BOOLEAN NOT NULL DEFAULT true,
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "affectations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_audit" (
    "id" TEXT NOT NULL,
    "utilisateurId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "typeCible" TEXT NOT NULL,
    "idCible" TEXT NOT NULL,
    "metadonnees" JSONB,
    "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_audit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "filieres_nom_key" ON "filieres"("nom");

-- CreateIndex
CREATE INDEX "classes_anneeAcademique_idx" ON "classes"("anneeAcademique");

-- CreateIndex
CREATE UNIQUE INDEX "classes_filiereId_nom_anneeAcademique_key" ON "classes"("filiereId", "nom", "anneeAcademique");

-- CreateIndex
CREATE INDEX "inscriptions_classeId_estActive_idx" ON "inscriptions"("classeId", "estActive");

-- CreateIndex
CREATE UNIQUE INDEX "inscriptions_etudiantId_anneeAcademique_key" ON "inscriptions"("etudiantId", "anneeAcademique");

-- CreateIndex
CREATE INDEX "affectations_encadrantId_estActive_idx" ON "affectations"("encadrantId", "estActive");

-- CreateIndex
CREATE UNIQUE INDEX "affectations_etudiantId_anneeAcademique_key" ON "affectations"("etudiantId", "anneeAcademique");

-- CreateIndex
CREATE INDEX "journal_audit_utilisateurId_idx" ON "journal_audit"("utilisateurId");

-- CreateIndex
CREATE INDEX "journal_audit_typeCible_idCible_idx" ON "journal_audit"("typeCible", "idCible");

-- CreateIndex
CREATE INDEX "journal_audit_dateCreation_idx" ON "journal_audit"("dateCreation");

-- CreateIndex
CREATE INDEX "users_role_estActif_idx" ON "users"("role", "estActif");

-- AddForeignKey
ALTER TABLE "classes" ADD CONSTRAINT "classes_filiereId_fkey" FOREIGN KEY ("filiereId") REFERENCES "filieres"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inscriptions" ADD CONSTRAINT "inscriptions_etudiantId_fkey" FOREIGN KEY ("etudiantId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inscriptions" ADD CONSTRAINT "inscriptions_classeId_fkey" FOREIGN KEY ("classeId") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affectations" ADD CONSTRAINT "affectations_etudiantId_fkey" FOREIGN KEY ("etudiantId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affectations" ADD CONSTRAINT "affectations_encadrantId_fkey" FOREIGN KEY ("encadrantId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_audit" ADD CONSTRAINT "journal_audit_utilisateurId_fkey" FOREIGN KEY ("utilisateurId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
