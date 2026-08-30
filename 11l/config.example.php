<?php
// Kopie dieser Datei als config.php anlegen und echte Werte eintragen.
// config.php ist in .gitignore und darf NICHT committet werden.

// Die deployte Apps-Script-Web-App (endet auf /exec).
define('BRIDGE_URL', 'https://script.google.com/macros/s/DEIN_DEPLOYMENT/exec');

// Der ACCESS_TOKEN aus den Apps-Script-Skripteigenschaften.
define('BRIDGE_TOKEN', 'HIER_DAS_ECHTE_TOKEN');

// Login: bcrypt-Hash des Passworts, Kostenfaktor 12.
//   Erzeugen:  htpasswd -nbBC 12 x 'DEIN_PASSWORT' | sed 's/^x://'
//   oder:      php -r "echo password_hash('DEIN_PASSWORT', PASSWORD_BCRYPT, ['cost'=>12]).PHP_EOL;"
define('AUTH_PASSWORD_HASH', '$2y$12$HIER_DER_BCRYPT_HASH');

// Zufälliges Geheimnis zum Signieren des Session-Cookies (>= 32 Byte hex).
//   Erzeugen:  openssl rand -hex 32
define('SESSION_SECRET', 'HIER_32_ZUFALLS_BYTES_HEX');
