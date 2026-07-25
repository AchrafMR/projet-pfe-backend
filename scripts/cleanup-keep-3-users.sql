-- ============================================================================
-- Nettoyage BDD PFE — ne conserver QUE 3 utilisateurs et ce qui leur est lié
-- ============================================================================
-- Utilisateurs conservés :
--   fa1f137b-c6e9-4702-aa23-b8ee04c11eb6  saber@gmail.com  (encadrant)
--   059d050b-af4c-4ac7-abe5-8d40e6298a1f  admin@pfe.local  (administration)
--   b2056294-edda-4099-9735-938f1bbef03d  test@gmail.com   (etudiant)
--
-- Principe : un enregistrement n'est conservé que si TOUS les utilisateurs
-- qu'il référence font partie du trio. Cela garantit l'intégrité référentielle
-- alors qu'il ne restera que 3 lignes dans "users" (toutes les FK vers users
-- sont ON DELETE RESTRICT, sauf les tokens et membres_jury->soutenances en
-- CASCADE).
--
-- Ordre : suppression enfant -> parent. Aucune utilisation de TRUNCATE, aucune
-- désactivation de contrainte. Transaction unique : tout ou rien.
--
-- Vérifié sur les données réelles : aucun enregistrement conservé ne référence
-- un 4e utilisateur (projet, jury, messages, réunions, revues/analyses).
-- ============================================================================

BEGIN;

-- --------------------------------------------------------------------------
-- 1. membres_jury  (référence soutenances[CASCADE] + users[RESTRICT])
--    On supprime tout jury dont la soutenance n'est pas conservée
--    OU dont le membre n'est pas dans le trio.
-- --------------------------------------------------------------------------
DELETE FROM membres_jury
WHERE "soutenanceId" NOT IN (
        SELECT id FROM soutenances
        WHERE "projetId" IN (
              SELECT id FROM projets
              WHERE "etudiantId"  IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
                AND "encadrantId" IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
        )
      )
   OR "utilisateurId" NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d');

-- --------------------------------------------------------------------------
-- 2. notes  (référence projets[RESTRICT])
-- --------------------------------------------------------------------------
DELETE FROM notes
WHERE "projetId" NOT IN (
        SELECT id FROM projets
        WHERE "etudiantId"  IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
          AND "encadrantId" IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
      );

-- --------------------------------------------------------------------------
-- 3. soutenances  (référence projets[RESTRICT] ; jury déjà purgé)
-- --------------------------------------------------------------------------
DELETE FROM soutenances
WHERE "projetId" NOT IN (
        SELECT id FROM projets
        WHERE "etudiantId"  IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
          AND "encadrantId" IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
      );

-- --------------------------------------------------------------------------
-- 4. revues_code  (référence documents[RESTRICT] + users[RESTRICT])
-- --------------------------------------------------------------------------
DELETE FROM revues_code
WHERE "documentId" NOT IN (
        SELECT id FROM documents
        WHERE "projetId" IN (
              SELECT id FROM projets
              WHERE "etudiantId"  IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
                AND "encadrantId" IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
        )
      )
   OR "declenchePar" NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d');

-- --------------------------------------------------------------------------
-- 5. analyses_rapport  (référence documents[RESTRICT] + users[RESTRICT])
-- --------------------------------------------------------------------------
DELETE FROM analyses_rapport
WHERE "documentId" NOT IN (
        SELECT id FROM documents
        WHERE "projetId" IN (
              SELECT id FROM projets
              WHERE "etudiantId"  IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
                AND "encadrantId" IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
        )
      )
   OR "declenchePar" NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d');

-- --------------------------------------------------------------------------
-- 6. documents  (référence projets[RESTRICT] ; revues/analyses déjà purgées)
-- --------------------------------------------------------------------------
DELETE FROM documents
WHERE "projetId" NOT IN (
        SELECT id FROM projets
        WHERE "etudiantId"  IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
          AND "encadrantId" IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
      );

-- --------------------------------------------------------------------------
-- 7. messages  (référence projets + expediteur/destinataire[RESTRICT])
-- --------------------------------------------------------------------------
DELETE FROM messages
WHERE "projetId" NOT IN (
        SELECT id FROM projets
        WHERE "etudiantId"  IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
          AND "encadrantId" IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
      )
   OR "expediteurId"   NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
   OR "destinataireId" NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d');

-- --------------------------------------------------------------------------
-- 8. reunions  (référence projets + creePar[RESTRICT])
-- --------------------------------------------------------------------------
DELETE FROM reunions
WHERE "projetId" NOT IN (
        SELECT id FROM projets
        WHERE "etudiantId"  IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
          AND "encadrantId" IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
      )
   OR "creePar" NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d');

-- --------------------------------------------------------------------------
-- 9. projets  (référence users[RESTRICT] ; tous les enfants déjà purgés)
-- --------------------------------------------------------------------------
DELETE FROM projets
WHERE NOT (
        "etudiantId"  IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
    AND "encadrantId" IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
      );

-- --------------------------------------------------------------------------
-- 10. affectations  (référence etudiant + encadrant[RESTRICT])
-- --------------------------------------------------------------------------
DELETE FROM affectations
WHERE "etudiantId"  NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d')
   OR "encadrantId" NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d');

-- --------------------------------------------------------------------------
-- 11. inscriptions  (référence users + classes[RESTRICT]) -> à purger AVANT classes
-- --------------------------------------------------------------------------
DELETE FROM inscriptions
WHERE "etudiantId" NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d');

-- --------------------------------------------------------------------------
-- 12. journal_audit  (référence users[RESTRICT])
-- --------------------------------------------------------------------------
DELETE FROM journal_audit
WHERE "utilisateurId" NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d');

-- --------------------------------------------------------------------------
-- 13. imports_historique  (référence users[RESTRICT])
-- --------------------------------------------------------------------------
DELETE FROM imports_historique
WHERE "effectuePar" NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d');

-- --------------------------------------------------------------------------
-- 14. notifications  (référence users[RESTRICT])
-- --------------------------------------------------------------------------
DELETE FROM notifications
WHERE "utilisateurId" NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d');

-- --------------------------------------------------------------------------
-- 15/16. tokens (CASCADE avec l'utilisateur, mais on purge explicitement ceux
--        des utilisateurs supprimés pour ne rien laisser d'orphelin logique).
-- --------------------------------------------------------------------------
DELETE FROM tokens_rafraichissement
WHERE "utilisateurId" NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d');

DELETE FROM tokens_reinitialisation
WHERE "utilisateurId" NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d');

-- --------------------------------------------------------------------------
-- 17. classes  (référence filieres[RESTRICT]) -> après inscriptions.
--     On ne garde que les classes encore référencées par une inscription
--     conservée (générique : robuste même si le trio avait une inscription).
-- --------------------------------------------------------------------------
DELETE FROM classes
WHERE id NOT IN (SELECT "classeId" FROM inscriptions);

-- --------------------------------------------------------------------------
-- 18. filieres  -> après classes. On ne garde que les filières encore
--     référencées par une classe conservée.
-- --------------------------------------------------------------------------
DELETE FROM filieres
WHERE id NOT IN (SELECT "filiereId" FROM classes);

-- --------------------------------------------------------------------------
-- 19. users  (en dernier : tous les enfants RESTRICT référençant un 4e user
--     ont été supprimés).
-- --------------------------------------------------------------------------
DELETE FROM users
WHERE id NOT IN ('fa1f137b-c6e9-4702-aa23-b8ee04c11eb6','059d050b-af4c-4ac7-abe5-8d40e6298a1f','b2056294-edda-4099-9735-938f1bbef03d');

-- --------------------------------------------------------------------------
-- Garde-fou : il doit rester exactement 3 utilisateurs, sinon on annule tout.
-- --------------------------------------------------------------------------
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM users;
  IF n <> 3 THEN
    RAISE EXCEPTION 'Abandon : % utilisateurs restants au lieu de 3', n;
  END IF;
END $$;

COMMIT;
