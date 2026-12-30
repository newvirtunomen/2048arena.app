# Third-Party Licenses & Attribution

2048 Arena is licensed under the MIT License (`LICENSE`).

## Original 2048 Concept Attribution
- Inspired by Gabriele Cirulli's original **2048** (MIT License, https://github.com/gabrielecirulli/2048), which was conceptually inspired by 1024 by Veewo Studio and Threes! by Asher Vollmer.

## Runtime & Build Dependencies
| Component | License | Usage |
| :--- | :--- | :--- |
| `@capacitor/core`, `@capacitor/android`, `@capacitor/cli` (`^7.4.3`) | MIT | Android WebView native packaging & lifecycle bridge |
| Python Standard Library (`http.server`, `sqlite3`, `hashlib`, `hmac`, `zipfile`) | PSF License | Backend HTTP API, SQLite persistence, backups & migrations |
| Google Identity Services (Optional OAuth Sign-In) | Google APIs Terms | Optional Google Sign-In when `GOOGLE_CLIENT_ID` is configured |
| AndroidX / Material / Credential Manager (Gradle transitive) | Apache-2.0 | Android Edge-to-Edge insets & native credential sign-in |

All icons, SVG badges, custom sound synthesizer, WASM bitboard engine, ARL sandbox, and N-Tuple training code in this repository are original project work under the MIT License.
