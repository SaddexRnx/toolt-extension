<p align="center"><a href="README.md">English</a> · <a href="README.ar.md">العربية</a> · <b>Français</b></p>

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo.svg" width="96" height="96" alt="To_olT">
</picture>

# To_olT for Chrome

<p><b>Clic droit sur une image ou un PDF pour le modifier, sans l’envoyer nulle part.</b></p>

<p><a href="https://toolt.sdxrnx.xyz/extension"><b>Télécharger l’extension</b></a> &nbsp;|&nbsp; <a href="https://toolt.sdxrnx.xyz">Ouvrir le site To_olT</a> &nbsp;|&nbsp; <a href="https://github.com/SaddexRnx/toolt">Code du site</a></p>

</div>

<p align="center"><img src="docs/background.webp" width="100%" alt="To_olT for Chrome"></p>

Voici l’extension Chrome de **[To_olT](https://toolt.sdxrnx.xyz)**, mon site gratuit de 175 outils pour fichiers. Le site fait tout sur une seule page. L’extension met les tâches les plus utiles dans le menu du clic droit, sans enregistrer le fichier d’abord.

## Ce qu’elle fait

- **Images :** enregistrer en JPG, PNG, WebP ou PDF, passer sous un poids (100 Ko, 200 Ko ou le vôtre), enlever le fond, changer les dimensions.
- **PDF :** alléger, transformer les pages en images, garder certaines pages, extraire le texte.
- **Langues :** français, anglais et arabe. Elle suit la langue et le mode sombre de Chrome.

<p align="center"><img src="docs/menu.webp" width="49%" alt=""> <img src="docs/pdf.webp" width="49%" alt=""></p>

## Nouveautés de la 1.0.1

Les fichiers gardent leur qualité : le même format rend l’original exact, WebP et PDF ne perdent rien, le JPG reste net et les détourages ont des bords plus propres. [Voir tous les changements](CHANGELOG.md).

## Installation

1. Téléchargez le zip sur **[toolt.sdxrnx.xyz/extension](https://toolt.sdxrnx.xyz/extension)** et décompressez-le.
2. Ouvrez `chrome://extensions` et activez le **Mode développeur**.
3. Cliquez sur **Charger l’extension non empaquetée** et choisissez le dossier `Toolt-extension`. Gardez ce dossier, Chrome y lit l’extension.
4. Faites un clic droit sur une image et choisissez **To_olT**.

Il faut Chrome 118 ou plus récent, sur ordinateur. L’extension n’est pas encore dans le Chrome Web Store. Si un PDF est déjà ouvert dans l’onglet, cliquez sur le bouton To_olT de la barre d’outils : le lecteur PDF de Chrome n’affiche pas les menus d’extensions.

## Vie privée

Les fichiers sont lus sur le site où ils se trouvent et traités sur votre ordinateur. Rien n’est envoyé et il n’y a aucun suivi. Le modèle qui enlève le fond est inclus dans l’extension. Si un fichier vient d’un autre site, Chrome vous demande votre accord avant que To_olT puisse le lire.

## La compiler vous-même

```
npm install
npm run build
```

Chargez ensuite le dossier `dist` dans Chrome.

## Le site

Besoin de plus ? **[toolt.sdxrnx.xyz](https://toolt.sdxrnx.xyz)** propose 175 outils pour PDF, images, vidéo, audio, documents et données. Son code est sur [SaddexRnx/toolt](https://github.com/SaddexRnx/toolt).

## Licence

[MIT](LICENSE) © 2026 Saddek Renane. Les bibliothèques utilisées sont dans [THIRD_PARTY.txt](THIRD_PARTY.txt).

Un bug ? Écrivez-moi sur [Telegram : @Saddex_x](https://t.me/Saddex_x).
