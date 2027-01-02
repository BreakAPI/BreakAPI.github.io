# BreakAPI: poprawka zgodności z APK 7.5.0

To pełna paczka GitHub Pages. Wgraj zawartość głównego folderu repozytorium. Przed wgraniem usuń stary plik `aweme/v1/music/detail` (bez rozszerzenia), ponieważ teraz jest to folder `detail/index.html`, zgodny ze ścieżką wywoływaną przez APK.

Koniecznie korzystaj z osobnego poprawionego APK Break.ly-7.5.0-API-FIX.apk. W poprzednim APK 165 adresów URL było błędnych, a trzy ciągi miały nieprawidłowy format samej nazwy hosta. Na podstawie modeli z przesłanego APK dodano m.in. /aweme/v1/hot/music/, /aweme/v1/user/music/collect/, /aweme/v1/music/check/collect/, /aweme/v1/original/music/list/ i prawidłowe typy has_more: bool w MusicCollection oraz int w MusicList. Menu zawiera osiem kategorii i jeden istniejący dźwięk testowy. GitHub Pages jest hostingiem statycznym: filtrowanie, wyszukiwanie na serwerze i trwały zapis ulubionych nie działają dynamicznie. APK z nowym podpisem wymaga testu instalacji i działania na telefonie. Nie usuwaj starej aplikacji bez zabezpieczenia danych i szkiców.

Wszystkie Twoje filmy, obrazy, logowanie i pozostałe zasoby zostały zachowane. Skrypt generatora odświeża jedynie statyczne aliasy; nie nadpisuje głównych odpowiedzi dostosowanych do modeli APK.

---

# Aktualizacja zgodności v3 (GitHub Pages, Musical.ly 7.5.0)

Porównano publiczne odpowiedzi list i kolekcji z dostarczonym przez użytkownika działającym API kolegi. Wartości dopasowano: ID 10001, nazwa Moja Muzyka, ścieżki obrazów w katalogu głównym (banner.jpg i backgroundbutton.jpg). Wszystkie adresy prowadzą do BreakAPI. Ujednolicono wyłącznie powiązane dane muzyki o dawnym ID 20001 w feedach, nie zmieniając pozostałych danych filmów, profili i logowania. Dodatkowe statyczne endpointy mają teraz kompaktowe odpowiedzi. Pole duration=15 zachowuje wartość referencyjną, rzeczywiste audio trwa ok. 8 sekund. Jest to test zgodności, nie potwierdzone rozwiązanie na telefonie.

Skrypt build-music-static.js kopiuje małe odpowiedzi główne do dodatkowych statycznych ścieżek. Rozbudowany dynamiczny backend nadal wymaga Vercel; na GitHub Pages działają wyłącznie odpowiedzi statyczne.

---

# Aktualizacja: Musical.ly 7.5.0 na GitHub Pages

W tej pełnej paczce pięć głównych statycznych endpointów muzyki ma uproszczony format JSON ustalony w porównaniu ze zgłoszonym działającym API kolegi. Zachowano jedną kategorię, jeden dźwięk testowy, numeryczne ID i adresy wyłącznie w domenie BreakAPI. Pole duration=15 zachowuje wartość używaną w referencji; rzeczywisty przesłany MP3 trwa około 8 sekund. Format i typy danych sprawdzono statycznie, ale działanie na telefonie nie zostało jeszcze potwierdzone.

Wgraj zawartość głównego folderu repozytorium na GitHub Pages. Nie trzeba używać Vercel, żeby udostępnić te statyczne odpowiedzi. Dynamiczne wyszukiwanie, filtrowanie i ulubione nadal wymagają serwera wykonującego kod. Pozostałe pliki i rozbudowany backend zachowano z poprzedniego ZIP-a.

Generator scripts/build-music-static.js aktualizuje tylko dodatkowe statyczne ścieżki. Pięć głównych plików zgodności 7.5.0 należy edytować ręcznie; generator celowo ich nie nadpisuje.

---

# BreakAPI — obsługa menu muzyki

Zmiana dotyczy tylko backendu i danych API. Strona główna, filmy, istniejące feedy i frontend aplikacji nie zostały przebudowane.

## Uruchomienie

1. Rozpakuj ZIP i wgraj zawartość katalogu BreakAPI.github.io-main do swojego repozytorium (zachowaj podkatalogi).
2. Aby wyszukiwanie, ulubione i filtrowanie działały dynamicznie, opublikuj projekt na Vercel, gdzie wykonuje się api/index.js; ustaw adres API w swoim kliencie na domenę tego wdrożenia.
3. Na GitHub Pages działają wyłącznie statyczne odpowiedzi JSON. Parametry zapytania nie filtrują danych, a dodawanie ulubionych nie zapisuje stanu.
4. Sprawdź endpointy niżej na swojej domenie. Dokładne ścieżki i model odpowiedzi konkretnej wersji aplikacji należy potwierdzić na podstawie jej żądań/odpowiedzi. Nie wymieniano pliku aplikacji i nie testowano połączenia z telefonem.

## Przykładowe endpointy

| Funkcja | Wywołanie |
| --- | --- |
| Kategorie i listy | GET /aweme/v1/music/collection |
| Kategorie (REST) | GET /rest/v2/music/categories |
| Popularne | GET /aweme/v1/hotsearch/music/billboard |
| Popularne (REST) | GET /rest/v2/music/hot |
| Katalog | GET /rest/v2/music/list |
| Kategoria Hip-Hop | GET /aweme/v1/music/list?mc_id=2 |
| Wyszukiwanie | GET /aweme/v1/music/search?keyword=Hip-Hop |
| Wyszukiwanie (REST) | GET /rest/v2/music/search?q=Hip-Hop |
| Szczegóły | GET /aweme/v1/music/detail?music_id=20002 |
| Ulubione | GET /rest/v2/music/favorites?uid=50001 |
| Dodaj do ulubionych | POST /aweme/v1/music/collect (music_id=20002, type=1, uid=50001) |
| Usuń z ulubionych | POST /aweme/v1/music/collect (music_id=20002, type=0, uid=50001) |
| Stronicowanie | GET /rest/v2/music/list?cursor=0&count=4 |

Obsługiwane są ciała JSON i formularze URL-encoded oraz alternatywne nazwy parametrów. Odpowiedzi zawierają m.in. music_list, mc_list, play_url, play_addr, cover_thumb, collect_stat, status_code, cursor i has_more, a także dodatkowe aliasy pod starsze modele. Adresy do okładek i MP3 są bezwzględne.

## Własne utwory

Źródło danych: music-data/catalog.json i music-data/collections.json. W przesłanym archiwum istnieje jeden MP3 (ok. 8 sekund), chociaż opisano go jako kilka pozycji. Zachowano dotychczasowe ID, tytuły i okładki wpisów i oznaczono wszystkie jako is_demo. Żaden nowy utwór nie został pobrany. Każda pozycja testowa odtwarza ten sam dostarczony plik. Dodając własne/licencjonowane audio, zmień ścieżkę play_url, metadane, długość, okładkę i collection_id oraz usuń is_demo.

Ulubione działają w pamięci procesu, osobno według uid; bez bazy danych mogą zniknąć po restarcie i między instancjami Vercel. Nie jest to mechanizm uwierzytelniania; do produkcyjnego zapisu prywatnych ulubionych potrzebna jest baza oraz uwierzytelnianie.

Po zmianie katalogu odśwież pliki statyczne:
```sh
node scripts/build-music-static.js
```

Testy lokalne (bez instalacji paczek):
```sh
node tests/music.test.js
```
