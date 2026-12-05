# Agent OS

Un tableau de bord pour gérer ses agents Claude Code, ses skills et ses connecteurs, avec un diagramme nodal (agents au centre, skills à droite, connecteurs à gauche).

- Ouvrir `index.html` dans un navigateur : aucune installation, aucun serveur.
- Tirer le point à droite d'un agent vers un skill ou un connecteur pour les relier.
- Chaque agent et chaque skill montre le fichier que Claude Code lira (`.claude/agents/<nom>.md`, `.claude/skills/<nom>/SKILL.md`).
- « Exporter » génère un .zip de ces fichiers (ou un script à coller dans un terminal) et une sauvegarde JSON réimportable.
- Hors de claude.ai, les modifications restent en brouillon dans le navigateur (localStorage) ; utilise l'export JSON pour les garder.
