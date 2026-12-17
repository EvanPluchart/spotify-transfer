# Transfert Spotify

Une page locale pour tout copier d'un ancien compte Spotify vers un nouveau : titres likés,
playlists (recréées à l'identique), playlists suivies, albums, artistes, podcasts et épisodes.

Zéro dépendance, pas de build, pas de serveur distant : la page parle directement à Spotify depuis
ton navigateur (OAuth PKCE, sans client secret).

![Interface de Transfert Spotify après un transfert](docs/screenshot.png)

## Démarrage (≈ 5 min)

1. **Créer une app Spotify** sur <https://developer.spotify.com/dashboard>, avec le compte qui a
   **Premium** (exigé par Spotify pour le propriétaire de l'app) :
   - Redirect URI : `http://127.0.0.1:8888/callback`
   - API : **Web API**
   - Copier le **Client ID** dans *Settings*.
2. **User Management** de l'app : ajouter l'autre compte (nom + e-mail exact du compte Spotify).
3. Lancer :
   ```bash
   git clone https://github.com/EvanPluchart/spotify-transfer && cd spotify-transfer
   npm start
   ```
4. Ouvrir <http://127.0.0.1:8888>, coller le Client ID, connecter l'ancien compte puis le nouveau
   (sur la page Spotify, « Ce n'est pas vous ? » pour changer de compte), cocher, **Transférer**.

Faire faire la mise en place par une IA qui pilote le navigateur : donne-lui ce dépôt, tout est
décrit pas à pas dans [AGENTS.md](AGENTS.md).

## Bon à savoir

- Rien n'est supprimé de l'ancien compte.
- Relancer le transfert complète ce qui manque, sans doublon (utile si le quota Spotify coupe en route).
- Les playlists sont reconnues par leur nom : si le nouveau compte a déjà une playlist du même nom,
  les titres manquants y sont ajoutés au lieu d'en créer une seconde.
- Une catégorie en erreur n'arrête pas les autres ; seul le quota Spotify arrête tout.
- Les titres likés gardent leur ordre par lots de 40 ; l'option « Ordre exact » le garde titre par
  titre, en beaucoup plus lent.
- Non transférables : fichiers locaux, titres retirés de Spotify, pochettes de playlists, historique.

## Développement

```bash
npm test   # tests des helpers purs (node:test)
```

Node ≥ 20.11. Licence MIT. Outil personnel, non affilié à Spotify.
