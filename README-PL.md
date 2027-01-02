# BreakAPI — prawdziwe konta (aktualizacja serwera)

Ta paczka to mała nakładka na dotychczasowe BreakAPI, nie zamiennik katalogu muzyki i filmów. Zawiera serwer Node.js z SQLite. Nie uruchomi się na GitHub Pages: Pages serwuje pliki, nie uruchamia serwera ani bazy.

## Instalacja
1. Wypakuj pliki tej paczki do głównego folderu repozytorium BreakAPI, obok katalogu aweme i plików MP4/MP3. Zachowaj istniejące zasoby. Nie udostępniaj bazy SQLite ani przesłanych danych w GitHub.
2. Na komputerze lub serwerze zainstaluj Node.js 24 i FFmpeg (ffmpeg i ffprobe w PATH).
3. Test lokalny: w folderze repozytorium uruchom `npm test`, potem `npm start`. W systemie Linux opcjonalnie ustaw zmienne jak poniżej. API lokalne domyślnie działa na http://localhost:3000. Nie przesyłaj prawdziwych haseł przez HTTP.
4. Produkcja: potrzebny jest host obsługujący stale działający proces i trwały dysk. Skonfiguruj HTTPS (np. reverse proxy) oraz zmienne:
   - PUBLIC_URL=https://TWOJA-DOMENA (bez końcowego ukośnika, ta sama domena co API)
   - NODE_ENV=production
   - DATA_DIR=/data (trwały katalog zapisywalny przez proces, poza publicznym katalogiem strony)
   - PORT=3000
   - HOST=0.0.0.0 (w kontenerze) albo 127.0.0.1 (lokalny reverse proxy).
   W Dockerze użyj dołączonego Dockerfile, z trwałym wolumenem /data i reverse proxy HTTPS. Nie wystawiaj portu 3000 bez TLS w internecie. Przykład lokalny build: docker build -t breakapi-account . 
5. Po uruchomieniu nowej domeny należy zmienić adresy API w APK z breakapi.github.io na tę domenę. Nie zostało to wykonane — potrzebny jest adres rzeczywistego serwera i test na Androidzie. GitHub Pages może nadal przechowywać stare publiczne zasoby.

## API (JSON lub formularz)
Wszystkie operacje modyfikujące wymagają POST albo PATCH zgodnie z tabelą. Logowanie zwraca token i cookie sessionid. Następne wywołania używają Authorization: Bearer TOKEN, x-tt-token lub cookie. Nie podawaj hasła lub tokenu w URL.

| Funkcja | POST | Pola |
|---|---|---|
| Rejestracja | /account/register lub /passport/email/register/ | username, password, opcjonalne email, nickname |
| Logowanie | /account/login lub /passport/user/login/ | username lub email, password |
| Wylogowanie | /account/logout | — |
| Edycja | /account/profile lub /aweme/v1/commit/user/ | nickname, signature |
| Zdjęcie | /account/avatar lub /aweme/v1/upload/image/ | multipart: file (JPG/PNG/WebP, 8 MiB) |
| Wysłanie filmu | /account/video lub /aweme/v1/create/video/ | multipart: file (MP4, 50 MiB, 3 min) |
| Publikacja | /account/publish lub /aweme/v1/create/aweme/ | video_id z etapu wysłania, desc, music_id (opcjonalne) |
| Wyślij i opublikuj | /account/post | multipart: file, desc, opcjonalne music_id |
| Usuń własny film | /account/delete | aweme_id |

GET /account/me — własny profil.
GET /aweme/v1/user/?user_id=ID — publiczny profil.
GET /aweme/v1/feed/ — nowe i wcześniejsze filmy.
GET /aweme/v1/aweme/post/?user_id=ID — filmy użytkownika.
GET /health — stan serwera.
GET /aweme/v1/music/list/?mc_id=ID — kategorie z istniejącego katalogu.

Uwaga: wywołania w APK wyszukane na podstawie ciągów znaków; odpowiedzi i nazwy pól są adaptacją starego API. W szczególności natywny SDK uploadu może wymagać dodatkowego protokołu, endpointu upload/authkey, innego formatu lub stałego serwera uploadu. Nie emulujemy jego kluczy ani nie udajemy sukcesu. Nie są zaimplementowane SMS, logowanie społecznościowe, potwierdzanie e-maila, odzyskiwanie hasła, obserwowanie i moderacja. Konto można utworzyć loginem i hasłem bez e-maila; e-mail jeśli podany nie jest zweryfikowany.

## Dane i bezpieczeństwo
- Hasła: scrypt z indywidualną solą, nie zapisujemy haseł jawnie.
- Losowe tokeny, w bazie przechowywane skróty tokenów; sesja 30 dni.
- Edycja i publikacja przypisana wyłącznie do użytkownika z sesji, nie do podanego uid.
- SQLite i uploady zostają w DATA_DIR po restarcie. Rób kopie bazy i plików, najlepiej po zatrzymaniu procesu albo narzędziem SQLite backup.
- Limity rozmiaru i częstotliwości żądań; filmy i zdjęcia są ponownie kodowane.
- To wersja testowa backendu, nie gotowa publiczna sieć społecznościowa. Przed otwarciem rejestracji dla nieznanych osób dodaj politykę prywatności, kontrolę spamu, moderację, ograniczenia łącznej przestrzeni na dysku i usuwanie kont. Uruchamiaj przetwarzanie mediów w izolowanym kontenerze bez dostępu do sekretów i utrzymuj aktualne FFmpeg. Nie używaj prawdziwych danych w testach.
- Test lokalny nie dowodzi zgodności z klientem Musical.ly 7.5.0. Błędy żądań tej aplikacji należy porównać z odpowiedziami serwera.

## Testy
`npm test` tworzy tymczasową bazę, dwa fikcyjne konta i testowy niebieski film; nie dotyka prawdziwych danych. Sprawdza hasła, sesje, izolację kont, zdjęcie, film, feed, zapis po restarcie oraz wylogowanie. W folderze z dotychczasową paczką można używać także katalogu muzyki. W teście nie są sprawdzane SMS ani natywne operacje Androida.
