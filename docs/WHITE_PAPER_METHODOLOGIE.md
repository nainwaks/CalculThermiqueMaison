# ThermoMaison 3D — White Paper Technique & Méthodologie de Calcul

> **Objet du document** — Ce livre blanc documente de manière exhaustive l’ensemble des modèles physiques, normatifs et numériques implémentés dans **ThermoMaison 3D**. Chaque module est décrit avec ses hypothèses, ses équations exactes telles qu’implémentées dans le moteur de calcul, ainsi que la signification physique et l’unité de chaque variable.

---

## Architecture globale de la chaîne de calcul

Les calculs s’enchaînent de manière déterministe et strictement conservative : toute déperdition ou charge frigorifique calculée sur l’enveloppe 3D est réconciliée exactement sur le plan 2D pièce par pièce, puis injectée dans la simulation aéraulique et le dimensionnement commercial.

```mermaid
flowchart TD
    G["1. Géométrie 3D & Orientation\n(geometry.ts)"] --> T["2. Thermique des Parois & Sol\nISO 6946 · ISO 13370 · ISO 10077-1\n(thermal.ts)"]
    T --> P["3. Dynamique Estivale\nMatrices complexes ISO 13786\n(phaseShift.ts)"]
    G --> H["4. Bilan Thermique Hiver & Été\nEN 12831 · DJU · DJC · SRI\n(heatLoss.ts)"]
    T --> H
    P --> H
    S["5. Astronomie Solaire 3D\n(solarPath.ts)"] -.->|"Éclairage & Ombres 3D"| G
    H --> L["6. Implantation PAC Air-Air 2D\nCharges pièces · Modulation · Audit\n(pacLayoutEngine.ts)"]
    B["8. Analyseur de Plan Image\n(blueprintAnalyzer.ts)"] -->|"Pièces & Portes"| L
    L --> A["7. Simulation 2D Flux & Portée\nDarcy VMC · Jets PAC · Multigrille\n(airflowSimulation.ts)"]
    L --> M["9. Sélection Matériel Commercial\nDaikin & Hitachi R-32\n(pacHardwareCatalog.ts)"]
```

---

## 1. Géométrie 3D, Surfaces d’Enveloppe & Volumes Chauffés

**Module source** : `src/engine/geometry.ts`

### 1.1 Surfaces d’enveloppe d’un volume rectangulaire

Pour un volume parallélépipédique de longueur $L$ (axe Est–Ouest $X$), de largeur $W$ (axe Nord–Sud $Z$), de hauteur sous sablière $H$, de pente de toit $\theta \in [5^\circ, 60^\circ]$ ($\theta = 0^\circ$ pour un toit plat) et de nombre de niveaux $N_{\text{niv}} \ge 1$ :

- **Emprise au sol** :
$$A_{\text{sol}} = L \cdot W$$
- **Façades sous sablière** :
$$A_{\text{N}} = A_{\text{S}} = L \cdot H, \qquad A_{\text{E}} = A_{\text{O}} = W \cdot H$$
- **Toiture selon typologie** (en combles aménagés chauffés ; en combles perdus non chauffés, seule la surface horizontale $A_{\text{plaf}} = L \cdot W$ constitue la paroi déperditive) :
  - **Toit plat** : $h_{\text{faît}} = 0$, $A_{\text{toit}} = L \cdot W$.
  - **Toit 2 pans (pignon)**, faîtage selon $X$ :
    $$h_{\text{faît}} = \frac{W}{2}\tan\theta, \qquad L_{\text{ramp}} = \frac{W}{2\cos\theta}, \qquad A_{\text{pan}} = L \cdot L_{\text{ramp}}$$
    Les pignons Est/Ouest reçoivent le triangle supplémentaire $\Delta A_{\text{pignon}} = \frac{1}{2} W \cdot h_{\text{faît}}$, et le volume sous rampant vaut $V_{\text{combles}} = \frac{1}{2} L \cdot W \cdot h_{\text{faît}}$. Par symétrie, on permute $L \leftrightarrow W$ si le faîtage est selon $Z$.
  - **Toit 4 pans (croupe)**, avec $s_{\min} = \min(L,W)$, $s_{\max} = \max(L,W)$ et longueur de faîtage $L_f = s_{\max} - s_{\min}$ :
    $$h_{\text{faît}} = \frac{s_{\min}}{2}\tan\theta, \qquad A_{\text{trapèze}} = \frac{(s_{\max} + L_f)\cdot (s_{\min}/2)}{2\cos\theta}, \qquad A_{\text{croupe}} = \frac{s_{\min}^2}{4\cos\theta}$$
    $$V_{\text{combles}} = \frac{h_{\text{faît}} \cdot s_{\min} \cdot (2 s_{\max} + L_f)}{6}$$
  - **Toit monopente**, faîtage selon $X$ :
    $$h_{\text{faît}} = W \tan\theta, \qquad A_{\text{pan}} = \frac{L \cdot W}{\cos\theta}, \qquad V_{\text{combles}} = \frac{1}{2} L \cdot W \cdot h_{\text{faît}}$$

### 1.2 Surface habitable, trémie d’escalier et volume d’air chauffé

- **Surface habitable sous combles (loi Carrez, hauteur $> 1{,}80\text{ m}$)** :
  - 2 pans (faîtage $X$) : $A_{\text{hab,combles}} = L \cdot \min\!\left(W,\; \frac{2(h_{\text{faît}} - 1{,}8)}{\tan\theta}\right)$ si $h_{\text{faît}} > 1{,}8\text{ m}$.
  - 4 pans : $A_{\text{hab,combles}} = 0{,}85 \cdot A_{\text{sol}} \cdot \left(\frac{h_{\text{faît}} - 1{,}8}{h_{\text{faît}}}\right)^2$.
  - Monopente (faîtage $X$) : $A_{\text{hab,combles}} = L \cdot \min\!\left(W,\; \frac{h_{\text{faît}} - 1{,}8}{\tan\theta}\right)$.
- **Surface habitable automatique** (en déduisant l’emprise $A_{\text{trémie}}$ de la cage d’escalier toute hauteur aux étages supérieurs) :
$$A_{\text{hab,auto}} = \max\!\big(0,\; A_{\text{sol}}\cdot N_{\text{niv}} - A_{\text{trémie}}(N_{\text{niv}} - 1)\big) + A_{\text{hab,combles}}$$
  Si l’utilisateur saisit une surface habitable réelle $A_{\text{hab,réelle}}$ (hors épaisseur des murs), elle surcharge $A_{\text{hab,auto}}$ tout en conservant les surfaces d’enveloppe extérieures exactes.
- **Volume d’air chauffé** (avec hauteur sous plafond effective $h_{\text{sp}}$, et hauteur libre de cage d’escalier $h_{\text{esc}} = N_{\text{niv}}\,h_{\text{sp}} + 0{,}25(N_{\text{niv}}-1)$ par défaut) :
$$V_{\text{chauffé}} = (A_{\text{base}} - A_{\text{trémie}})\, h_{\text{sp}} + A_{\text{trémie}}\, h_{\text{esc}} + V_{\text{combles}}$$

### 1.3 Jonctions entre volumes chauffés et orientation géographique

- **Déduction des murs mitoyens chauffés** : si deux volumes chauffés $A$ et $B$ sont accolés à $\le 8\text{ cm}$, la surface de recouvrement $A_{\text{adj}} = \Delta_{\text{horiz}} \cdot \min(H_A, H_B)$ est retranchée de la surface extérieure brute :
$$A_{\text{exp}} = \max(0,\; A_{\text{brute}} - A_{\text{adj}})$$
- **Périmètre exposé du plancher bas** $P$ : somme des longueurs des 4 façades du volume diminuée des longueurs en contact avec un autre volume chauffé ou en limite `open_interior` / `party_wall_heated` (planché à $2\text{ m}$).
- **Azimut réel d’une paroi** : à partir de l’azimut de base $\gamma_0 \in \{0^\circ \text{ (N)},\, 90^\circ \text{ (E)},\, 180^\circ \text{ (S)},\, 270^\circ \text{ (O)}\}$ et de la rotation globale de la maison $\psi_{\text{maison}}$ (sens horaire) :
$$\gamma = (\gamma_0 + \psi_{\text{maison}}) \bmod 360^\circ$$

| Symbole | Signification | Unité |
| :--- | :--- | :--- |
| $L, W, H$ | Longueur (E–O), largeur (N–S), hauteur sablière du volume | $\text{m}$ |
| $\theta, h_{\text{faît}}$ | Pente de toiture et hauteur du faîtage au-dessus de la sablière | $^\circ$, $\text{m}$ |
| $h_{\text{sp}}, h_{\text{esc}}$ | Hauteur sous plafond moyenne et hauteur libre de la cage d’escalier | $\text{m}$ |
| $A_{\text{hab}}, V_{\text{chauffé}}$ | Surface habitable et volume d’air intérieur chauffé | $\text{m}^2$, $\text{m}^3$ |
| $A_{\text{exp}}, P$ | Surface d’enveloppe exposée et périmètre exposé du plancher bas | $\text{m}^2$, $\text{m}$ |
| $\gamma, \psi_{\text{maison}}$ | Azimut géographique réel de la paroi et rotation globale du bâtiment | $^\circ$ |

---

## 2. Thermique Stationnaire des Parois, Sol & Menuiseries

**Module source** : `src/engine/thermal.ts`

### 2.1 Parois opaques multicouches (NF EN ISO 6946)

Pour une paroi constituée de $n$ couches d’épaisseur $d_i$ (en $\text{m}$) et de conductivité thermique $\lambda_i$ (en $\text{W/(m}\cdot\text{K)}$) :

- **Couche homogène** :
$$R_i = \frac{d_i}{\lambda_i}$$
- **Couche hétérogène avec ossature bois** (fraction surfacique d’ossature $f \in [0;\; 0{,}4]$, conductivité isolant $\lambda_{\text{iso}}$ et ossature $\lambda_{\text{oss}}$) — moyenne entre borne supérieure (flux parallèles) et borne inférieure (isothermes parallèles) selon ISO 6946 :
$$\lambda_{\parallel} = (1-f)\lambda_{\text{iso}} + f\lambda_{\text{oss}}, \qquad R_{\text{sup}} = \left(\frac{1-f}{d_i/\lambda_{\text{iso}}} + \frac{f}{d_i/\lambda_{\text{oss}}}\right)^{-1}, \qquad R_{\text{inf}} = \frac{d_i}{\lambda_{\parallel}}$$
$$R_i = \frac{R_{\text{sup}} + R_{\text{inf}}}{2}, \qquad \lambda_{\text{eff},i} = \frac{d_i}{R_i}$$
- **Résistance thermique totale et coefficient de transmission $U$** :
$$R_{\text{tot}} = R_{si} + \sum_{i=1}^{n} R_i + R_{se}, \qquad U = \frac{1}{R_{\text{tot}}}$$

Valeurs normatives ISO 6946 de $R_{si}$ et $R_{se}$ ($\text{m}^2\cdot\text{K/W}$) :

| Type de paroi | Sens du flux | $R_{si}$ | $R_{se}$ (extérieur) | $R_{se}$ (local non chauffé) | $R_{se}$ (terre-plein) |
| :--- | :--- | :---: | :---: | :---: | :---: |
| Mur | Horizontal | $0{,}13$ | $0{,}04$ | $0{,}13$ | — |
| Toiture / Plafond | Ascendant | $0{,}10$ | $0{,}04$ | $0{,}10$ | — |
| Plancher bas | Descendant | $0{,}17$ | $0{,}04$ | $0{,}17$ | $0{,}00$ |

### 2.2 Transfert thermique par le sol (NF EN ISO 13370 + NF EN 12831)

Les planchers bas sur terre-plein, vide sanitaire ou sous-sol bénéficient à la fois de la **résistance thermique de la masse de terre** et d’une **température de sol amortie** $T_{\text{sol,hiver}}$ par grand froid.

- **Dimension caractéristique du plancher** et **facteur de réduction de température** :
$$B' = \max\!\left(1{,}5,\; \frac{A_{\text{sol}}}{0{,}5\,P}\right), \qquad b_{\text{sol}} = \operatorname{clamp}_{[0{,}1;\,1{,}0]}\!\left(\frac{T_{\text{int}} - T_{\text{sol,hiver}}}{T_{\text{int}} - T_{\text{base}}}\right)$$
  Avec conductivité standard du sol argilo-sableux $\lambda_g = 2{,}0\text{ W/(m}\cdot\text{K)}$ et épaisseur de mur périphérique $w = 0{,}30\text{ m}$.

- **Cas 1 — Dalle sur terre-plein (`ground_slab`)** :
$$d_t = w + \lambda_g \left(R_{si} + \sum R_i + 0{,}04\right)$$
$$U_{\text{eq}} = \begin{cases} \dfrac{2\lambda_g}{\pi B' + d_t}\ln\!\left(\dfrac{\pi B'}{d_t} + 1\right) & \text{si } d_t < B' \\[10pt] \dfrac{\lambda_g}{0{,}457\,B' + d_t} & \text{si } d_t \ge B' \end{cases}, \qquad R_{\text{eq}} = \frac{1}{U_{\text{eq}}}, \qquad b_{\text{eff}} = b_{\text{sol}}$$

- **Cas 2 — Vide sanitaire ventilé (`crawlspace`)** :
  On calcule la conductance du sol nu $U_g$ avec $d_g = w + 0{,}21\,\lambda_g$ par la même formule par morceaux, puis la conductance de ventilation/périphérie $U_x = \frac{2\times 0{,}6\times 1{,}5}{B'} + 0{,}35$ :
$$R_{\text{tampon}} = \frac{1}{U_g + U_x}, \qquad R_{\text{eq}} = R_{si} + \sum R_i + 0{,}17 + R_{\text{tampon}}, \qquad b_{\text{eff}} = \frac{U_g\,b_{\text{sol}} + 0{,}85\,U_x}{U_g + U_x}$$

- **Cas 3 — Sous-sol enterré non chauffé (`basement`)** :
$$R_{\text{eq}} = R_{si} + \sum R_i + 0{,}17 + 0{,}55, \qquad T_{\text{ss}} = 0{,}75\,T_{\text{sol,hiver}} + 0{,}25\,T_{\text{base}}, \qquad b_{\text{eff}} = \operatorname{clamp}_{[0{,}15;\,0{,}85]}\!\left(\frac{T_{\text{int}} - T_{\text{ss}}}{T_{\text{int}} - T_{\text{base}}}\right)$$

### 2.3 Menuiseries et ouvertures (NF EN ISO 10077-1)

Pour une ouverture de largeur $w_o$, hauteur $h_o$ et surface $A_w = w_o\,h_o$ :

- **Porte pleine (`door`)** : $U_w = U_{\text{base}}$ (ou $(U_{\text{base}}^{-1} + 0{,}12)^{-1}$ avec volet).
- **Fenêtre, porte-fenêtre, baie coulissante, baie vitrée fixe (`fixed_bay`)** :
  À partir de la fraction de cadre nominale $f_f$, du coefficient cadre $U_f$, de l’intercalaire $\psi_g$ et du vitrage $U_g$ :
  - Pour une **baie vitrée fixe** (absence d’ouvrant mobile et de chicane centrale) :
    $$f_{f,\text{eff}} = 0{,}55\,f_f, \qquad U_{f,\text{eff}} = 0{,}88\,U_f, \qquad \psi_{g,\text{eff}} = 0{,}90\,\psi_g$$
  - Pour les autres fenêtres : $f_{f,\text{eff}} = f_f$, $U_{f,\text{eff}} = U_f$, $\psi_{g,\text{eff}} = \psi_g$.
  - Surfaces et périmètre vitré estimé :
    $$A_f = A_w\,f_{f,\text{eff}}, \qquad A_g = A_w(1 - f_{f,\text{eff}}), \qquad l_g = 2(w_o + h_o)\sqrt{1 - f_{f,\text{eff}}}$$
  - **Coefficient global $U_w$** :
    $$U_w = \frac{A_g U_g + A_f U_{f,\text{eff}} + l_g \psi_{g,\text{eff}}}{A_w} + \Delta U_{\text{toit}}$$
    avec $\Delta U_{\text{toit}} = 0{,}15\text{ W/(m}^2\cdot\text{K)}$ pour une fenêtre de toit (`roof_window`, $0$ sinon).
  - **Correction volets** ($\Delta R_{\text{moy}} = 0{,}12\text{ m}^2\cdot\text{K/W}$ pondérée jour/nuit) :
    $$U_{w,\text{volets}} = \left(\frac{1}{U_w} + 0{,}12\right)^{-1}$$

| Symbole | Signification | Unité |
| :--- | :--- | :--- |
| $R_i, R_{\text{tot}}, R_{\text{eq}}$ | Résistances thermiques de couche, totale paroi, équivalente sol | $\text{m}^2\cdot\text{K/W}$ |
| $U, U_{\text{eq}}, U_w$ | Coefficients de transmission thermique paroi, plancher sol, menuiserie | $\text{W/(m}^2\cdot\text{K)}$ |
| $B', d_t, d_g$ | Dimension caractéristique du plancher et épaisseurs équivalentes ISO 13370 | $\text{m}$ |
| $b, b_{\text{eff}}$ | Facteur de réduction de température vis-à-vis de $T_{\text{base}}$ | — |
| $U_g, U_f, \psi_g, f_f$ | Performances vitrage, cadre, pont linéaire intercalaire et part de cadre | $\text{W/(m}^2\cdot\text{K)}$, $\text{W/(m}\cdot\text{K)}$, — |

---

## 3. Comportement Dynamique d’Été : Déphasage & Amortissement (NF EN ISO 13786)

**Module source** : `src/engine/phaseShift.ts`

Le transfert d’une onde thermique sinusoïdale de période $T = 86\,400\text{ s}$ ($24\text{ h}$), de pulsation $\omega = \frac{2\pi}{T}$, est résolu **exactement** par la méthode des **matrices de transfert complexes $2\times 2$** de la norme **NF EN ISO 13786**.

### 3.1 Matrice de transfert d’une couche $k$

Pour une couche d’épaisseur $d_k$, conductivité $\lambda_k$, masse volumique $\rho_k$ et chaleur spécifique $c_{p,k}$ (pondérées par $(1-f)$ et $f$ si ossature bois présente) :

- **Profondeur de pénétration périodique** et **épaisseur adimensionnelle** :
$$\delta_k = \sqrt{\frac{2\lambda_k}{\omega\,\rho_k\,c_{p,k}}}, \qquad \xi_k = \frac{d_k}{\delta_k}$$
- **Matrice complexe $Z_k(\omega)$** (avec $A = \sinh\xi_k\cos\xi_k$ et $B = \cosh\xi_k\sin\xi_k$) :
$$Z_k(\omega) = \begin{pmatrix} Z_{11} & Z_{12} \\ Z_{21} & Z_{11} \end{pmatrix}$$
$$Z_{11} = \cosh\xi_k\cos\xi_k + i\,\sinh\xi_k\sin\xi_k$$
$$Z_{12} = -\frac{\delta_k}{2\lambda_k}\big[(A + B) + i\,(B - A)\big], \qquad Z_{21} = -\frac{\lambda_k}{\delta_k}\big[(A - B) + i\,(A + B)\big]$$
- Les résistances superficielles $R_{se}$ et $R_{si}$ (et les lames d’air de masse négligeable $\rho \le 2\text{ kg/m}^3$) sont représentées par des matrices purement résistives :
$$Z_R(R) = \begin{pmatrix} 1 & -R \\ 0 & 1 \end{pmatrix}$$

### 3.2 Produit matriciel global, déphasage et transmittance périodique

La matrice globale est obtenue par produit ordonné de l’extérieur vers l’intérieur :
$$Z_{\text{tot}}(\omega) = Z_R(R_{se}) \cdot \left(\prod_{k=n}^{1} Z_k(\omega)\right) \cdot Z_R(R_{si})$$

La **transmittance thermique périodique** $Y_{12}$ vaut $Y_{12} = -\dfrac{1}{Z_{\text{tot},12}(\omega)}$. On en déduit :

- **Déphasage thermique** $\varphi$ (en heures) par dépliage continu de phase (*phase unwrapping*) en 24 incréments de $\omega \in (0, \omega_{24\text{h}}]$ afin de suivre sans ambiguïté les parois dépassant $12\text{ h}$ ou $24\text{ h}$ :
$$\varphi = \frac{\arg_{\text{unwrapped}}\!\big(-Z_{\text{tot},12}(\omega_{24\text{h}})\big)}{2\pi} \times 24 \quad [\text{h}]$$
- **Module de transmittance périodique** $|Y_{12}|$, **facteur de décrément** $f_d$, **facteur d’amortissement** $\mu$ et **atténuation en %** :
$$|Y_{12}| = \frac{1}{|Z_{\text{tot},12}(\omega_{24\text{h}})|}, \qquad f_d = \min\!\left(1,\;\frac{|Y_{12}|}{U}\right), \qquad \mu = \frac{1}{f_d}, \qquad \text{Atténuation} = (1 - f_d)\times 100\%$$

| Symbole | Signification | Unité |
| :--- | :--- | :--- |
| $\omega, T$ | Pulsation ($\frac{2\pi}{86400}$) et période du cycle diurne ($24\text{ h}$) | $\text{rad/s}$, $\text{s}$ |
| $\delta_k, \xi_k$ | Profondeur de pénétration thermique et épaisseur réduite | $\text{m}$, — |
| $Z_{\text{tot},12}, |Y_{12}|$ | Terme de transfert complexe et transmittance thermique périodique | $\text{m}^2\cdot\text{K/W}$, $\text{W/(m}^2\cdot\text{K)}$ |
| $\varphi, f_d, \mu$ | Déphasage, facteur de décrément et facteur d’amortissement | $\text{h}$, —, — |

---

## 4. Bilan Thermique Global : Chauffage Hiver & Climatisation Été

**Modules sources** : `src/engine/heatLoss.ts`, `src/data/summer2026Bordeaux.ts`

### 4.1 Déperditions de dimensionnement par grand froid (NF EN 12831)

Avec l’écart de température de base $\Delta T = \max(1,\; T_{\text{int}} - T_{\text{base}})$ :

1. **Transmission par les parois opaques et menuiseries** :
$$H_{T,\text{env}} = \sum_{s \in \text{parois}} \Big(U_{\text{eff},s}\,A_{\text{opaque},s}\,b_{\text{eff},s} + \sum_{o \in s} U_{w,o}\,A_{w,o}\,b_{\text{eff},s}\Big) \quad [\text{W/K}]$$
   où $A_{\text{opaque},s} = \max(0,\; A_{\text{exp},s} - \sum A_{w,o})$.
2. **Ponts thermiques** $H_{\psi}$ :
$$H_{\psi} = \begin{cases} H_{T,\text{env}} \cdot \dfrac{p_{\psi}}{100} & \text{mode forfaitaire (\%)} \\[6pt] H_{\psi,\text{fixe}} & \text{mode valeur fixe (W/K)} \end{cases}, \qquad H_T = H_{T,\text{env}} + H_{\psi}$$
3. **Renouvellement d’air (VMC + infiltrations)** — capacité thermique volumique de l’air $\rho_{\text{air}}\,c_{p,\text{air}} = 0{,}34\text{ Wh/(m}^3\cdot\text{K)}$ :
   - **Débit hygiénique VMC** $Q_{\text{vmc}}$ ($\text{m}^3/\text{h}$) :
     - Mode forfaitaire au volume : $Q_{\text{vmc}} = V_{\text{chauffé}} \cdot \text{ACH}_{\text{vmc}}$ (Naturelle $0{,}55$, SF Auto $0{,}45$, Hygro A $0{,}35$, Hygro B $0{,}28$, DF $0{,}40\text{ vol/h}$, ou valeur forcée).
     - Mode *entrées d’air des menuiseries* (hors VMC DF) : $Q_{\text{vmc}} = \left(\sum Q_{\text{entrée},\max}\right) \cdot f_{\text{usage}}$ (défaut $f_{\text{usage}} = 0{,}55$ en Hygro B, $0{,}75$ en Hygro A, $0{,}90$ en Auto).
   - **Débit d’infiltrations parasites** : $Q_{\text{inf}} = V_{\text{chauffé}} \cdot \text{ACH}_{\text{inf}}$ (Passif $0{,}03$, RT2012 $0{,}08$, Bon $0{,}12$, Moyen $0{,}20$, Faible $0{,}35\text{ vol/h}$).
   - **Coefficient de déperdition par ventilation** (avec rendement échangeur $\eta_{\text{DF}} \in [0;\,0{,}95]$ uniquement en double flux) :
$$H_v = 0{,}34\,Q_{\text{vmc}}(1 - \eta_{\text{DF}}) + 0{,}34\,Q_{\text{inf}} \quad [\text{W/K}]$$
4. **Déperdition totale et indicateurs normalisés** :
$$H_{\text{tot}} = H_T + H_v, \qquad \Phi_{\text{tot}} = H_{\text{tot}}\,\Delta T \quad [\text{W}]$$
$$G = \frac{H_{\text{tot}}}{V_{\text{chauffé}}} \;\;[\text{W/(m}^3\cdot\text{K)}], \qquad U_{\text{bât}} = \frac{H_T}{A_{\text{enveloppe,tot}}} \;\;[\text{W/(m}^2\cdot\text{K)}], \qquad q_{\text{spec}} = \frac{\Phi_{\text{tot}}}{A_{\text{hab}}} \;\;[\text{W/m}^2]$$
5. **Puissance générateur recommandée** :
$$P_{\text{reco}} = \Phi_{\text{tot}}\cdot f_{\text{sec}} + P_{\text{ECS}}$$
   où $f_{\text{sec}} \in [0{,}8;\,1{,}5]$ est le facteur de surpuissance (défaut $1{,}20$) et $P_{\text{ECS}}$ n’est ajouté qu’en mode chaudière avec option ECS.

### 4.2 Consommation annuelle de chauffage, coût et $\text{CO}_2$ (Méthode DJU)

- **DJU corrigés de la température de consigne** :
$$\text{DJU}_{\text{eff}} = \max\!\big(100,\; \text{DJU}_{18} + 210\,(T_{\text{int}} - 19)\big)$$
- **Apports solaires gratuits hivernaux** sur les vitrages extérieurs ($b_{\text{eff}} \ge 0{,}8$) :
$$I_{\text{hiv}}(\gamma) = \big(250 + 165\cos(\gamma - 180^\circ) + 25\cos^2(\gamma - 180^\circ)\big)\cdot k_{\text{toit}} \cdot k_{\text{zone}}$$
  avec $k_{\text{toit}} = 1{,}15$ (fenêtre de toit) ou $1{,}0$, et $k_{\text{zone}} = 1{,}30$ (H3), $1{,}05$ (H2), $0{,}90$ (H1).
$$E_{\text{sol,hiv}} = \sum_{o} (0{,}75\,A_{w,o}) \cdot g_o \cdot I_{\text{hiv}}(\gamma_o) \cdot 0{,}72 \quad [\text{kWh/an}]$$
- **Besoin annuel net de chauffage** (apports internes forfaitaires de $10\%$ des pertes brutes) :
$$E_{\text{brut}} = \frac{H_{\text{tot}}\cdot \text{DJU}_{\text{eff}}\cdot 24}{1000}, \qquad E_{\text{chauf}} = \max\!\big(0,\; 0{,}90\,E_{\text{brut}} - E_{\text{sol,hiv}}\big)$$
- **Énergie finale, coût annuel et émissions $\text{CO}_2$** :
  - **PAC Air-Air** : $E_{\text{fin}} = \dfrac{E_{\text{chauf}}}{\text{SCOP}}$, $\text{Coût}_{\text{hiv}} = E_{\text{fin}}\cdot p_{\text{élec}}$, $\text{CO}_{2,\text{hiv}} = 0{,}064\,E_{\text{fin}}$ ($\text{kgCO}_2\text{e}$).
  - **Chaudière gaz condensation** : $E_{\text{fin}} = \dfrac{E_{\text{chauf}}}{\eta_{\text{PCS}}}$, $\text{Coût}_{\text{hiv}} = E_{\text{fin}}\cdot p_{\text{gaz}}$, $\text{CO}_{2,\text{hiv}} = 0{,}227\,E_{\text{fin}}$ ($\text{kgCO}_2\text{e}$).

### 4.3 Charges estivales, SRI / Température Sol-Air & Climatisation

1. **Intégration météo estivale (DJC)** :
   - Sur série journalière réelle (*Été 2026 Bordeaux-Mérignac* ou CSV personnalisé $\{T_{\min,j}, T_{\max,j}\}$), chaque journée est discrétisée sur $24\text{ h}$ par une onde sinusoïdale :
     $$T(h) = \frac{T_{\min,j}+T_{\max,j}}{2} + \frac{T_{\max,j}-T_{\min,j}}{2}\sin\!\left(\frac{(h-9)\pi}{12}\right), \qquad \text{DJC}_j = \frac{1}{24}\sum_{h=0}^{23}\max\!\big(0,\, T(h) - T_{\text{int,été}}\big)$$
     La température de pointe $T_{\text{ext,été}}$ correspond au **97ᵉ percentile** des $T_{\max,j}$.
   - En mode *Normale de zone*, $\text{DJC}_{\text{eff}}$ et le nombre de jours climatisés $N_{\text{j,clim}}$ sont ajustés exponentiellement selon l’écart $\Delta s = 25 - T_{\text{int,été}}$ :
     $$N_{\text{j,clim}} = N_{\text{j,25}}\cdot 1{,}12^{\Delta s}, \qquad \text{DJC}_{\text{eff}} = \text{DJC}_{25}\cdot 1{,}20^{\Delta s} + 0{,}45\,\max(0,\Delta s)\,N_{\text{j,25}}$$

2. **Température sol-air et flux entrant des parois opaques (EN ISO 52016 + ISO 13786)** :
   Avec résistance superficielle estivale $R_{se,\text{été}} = 0{,}055\text{ m}^2\cdot\text{K/W}$, absorptance solaire extérieure $\alpha_s$ (dérivée du matériau / SRI), irradiation de pointe $I_{\text{pic}}$ ($850\text{ W/m}^2$ en toiture, $240 + 190\cos(\gamma - 235^\circ)$ en façade) et refroidissement radiatif vers le ciel $\Delta T_{\text{ciel}}$ ($3\text{ K}$ en toiture, $1\text{ K}$ en façade) :
$$T_{\text{surf,pic}} = T_{\text{ext,été}} + \max\!\big(0,\; \alpha_s\,I_{\text{pic}}\,R_{se,\text{été}} - \Delta T_{\text{ciel}}\big)$$
$$\Delta T_{\text{sa,moy}} = \max\!\left(0,\; \frac{\alpha_s\,I_{\text{jour}}\cdot 1000\,R_{se,\text{été}}}{24} - 0{,}6\,\Delta T_{\text{ciel}}\right), \qquad T_{\text{air,moy}} = T_{\text{ext,été}} - 5{,}0$$
$$\Delta T_{\text{stat}} = \max\!\big(0,\; T_{\text{air,moy}} + \Delta T_{\text{sa,moy}} - T_{\text{int,été}}\big), \qquad A_{\text{onde}} = \max\!\big(0,\; T_{\text{surf,pic}} - (T_{\text{air,moy}} + \Delta T_{\text{sa,moy}})\big)$$
   Le flux de chaleur de pointe traversant la paroi combine la composante moyenne ($U$) et la composante oscillante amortie ($|Y_{12}|$ issu d’ISO 13786) :
$$\varphi_{\text{pic}} = b_{\text{eff}}\big(U_{\text{eff}}\,\Delta T_{\text{stat}} + |Y_{12}|\,A_{\text{onde}}\big) \quad [\text{W/m}^2], \qquad \Phi_{\text{paroi,été}} = \varphi_{\text{pic}}\,A_{\text{opaque}} \quad [\text{W}]$$

3. **Apports solaires des vitrages, crédit fraîcheur sol et charge frigorifique de pointe** :
$$\Phi_{\text{sol,vit}} = \sum_o (0{,}75\,A_{w,o})\,g_o\,f_{\text{occult}}\,I_{\text{pic}}(\gamma_o)$$
   ($f_{\text{occult}} = 0{,}35$ avec volets, $0{,}90$ sans volets). Avec les apports internes $\Phi_{\text{int,été}} = 4{,}0\,A_{\text{hab}}$, les apports ventilation $\Phi_{\text{vent,été}} = H_v\max(0, T_{\text{ext,été}} - T_{\text{int,été}})$, la conduction des vitrages $\sum H_{T,w}\Delta T_{\text{été}}$ et le crédit rafraîchissant du plancher bas plafonné à $30\%$ ($\Phi_{\text{sol,crédit}} = 0{,}5\,U_{\text{sol}}\,A_{\text{sol}}\,b_{\text{sol}}\max(0, T_{\text{int,été}} - (T_{\text{sol,moy}}+3))$) :
$$\Phi_{\text{froid,pic}} = \Phi_{\text{sol,vit}} + \Phi_{\text{env,été}} + \Phi_{\text{vent,été}} + \Phi_{\text{int,été}} - \min\!\big(0{,}30\,\Phi_{\text{brut}},\; \Phi_{\text{sol,crédit}}\big)$$
$$P_{\text{froid,reco}} = \frac{1{,}10\,\Phi_{\text{froid,pic}}}{1000} \quad [\text{kW}]$$

4. **Besoin saisonnier et consommation de climatisation** :
$$E_{\text{clim}} = \max\!\left(0,\; \frac{(H_{\text{tot}}-H_{T,\text{sol}})\,\text{DJC}_{\text{eff}}\cdot 24}{1000} + 0{,}55\,E_{\text{sol,j}}\,N_{\text{j,clim}} + E_{\text{opaq,j}}\,N_{\text{j,clim}} + 0{,}045\,A_{\text{hab}}\,N_{\text{j,clim}} - \frac{\Phi_{\text{sol,crédit}}\cdot 10\,N_{\text{j,clim}}}{1000}\right)$$
$$E_{\text{élec,clim}} = \frac{E_{\text{clim}}}{\text{SEER}}, \qquad \text{CO}_{2,\text{été}} = 0{,}035\,E_{\text{élec,clim}}$$

5. **Comparaison des pics extrêmes (Appel de puissance réseau)** :
$$\text{COP}(T_{\text{base}}) = \operatorname{clamp}_{[1{,}7;\,\text{SCOP}]}\!\Big(\text{SCOP}\cdot\big(0{,}72 + 0{,}018(T_{\text{base}}+5)\big)\Big)$$
$$\text{EER}(T_{\text{ext,été}}) = \operatorname{clamp}_{[1{,}9;\,\text{SEER}]}\!\Big(\text{SEER}\cdot\big(0{,}58 - 0{,}015(T_{\text{ext,été}}-35)\big)\Big)$$
$$P_{\text{appel,hiv}} = \frac{\Phi_{\text{tot}}/1000}{\text{COP}(T_{\text{base}})}, \qquad P_{\text{appel,été}} = \frac{\Phi_{\text{froid,pic}}/1000}{\text{EER}(T_{\text{ext,été}})}$$

---

## 5. Astronomie Solaire & Trajectoire 3D

**Module source** : `src/engine/solarPath.ts`

Pour une latitude $\phi$ (déduite du code départemental, défaut $44{,}84^\circ$ Bordeaux), une déclinaison saisonnière $\delta \in \{+23{,}44^\circ \text{ été},\; 0^\circ \text{ équinoxe},\; -23{,}44^\circ \text{ hiver}\}$ et une heure solaire vraie $t_s$ (angle horaire $H_s = 15^\circ(t_s - 12)$) :

- **Hauteur angulaire au-dessus de l’horizon $\alpha_s$** :
$$\sin\alpha_s = \sin\phi\sin\delta + \cos\phi\cos\delta\cos H_s$$
- **Azimut géographique $\gamma_s$** ($0^\circ = \text{Nord}$, $180^\circ = \text{Sud}$, symétrisé l’après-midi pour $H_s > 0$) :
$$\cos\gamma_s = \frac{\sin\delta - \sin\phi\sin\alpha_s}{\cos\phi\cos\alpha_s}$$
- **Coordonnées cartésiennes 3D** sur la voûte de rayon $R_{\text{ciel}}$ (convention scène 3D : Nord $= -Z$, Sud $= +Z$, Est $= +X$, Ouest $= -X$) :
$$x = R_{\text{ciel}}\cos\alpha_s\sin\gamma_s, \qquad y = R_{\text{ciel}}\sin\alpha_s, \qquad z = -R_{\text{ciel}}\cos\alpha_s\cos\gamma_s$$

---

## 6. Implantation PAC Air-Air 2D, Modulation & Audit Qualité

**Module source** : `src/engine/pacLayoutEngine.ts`

### 6.1 Ventilation des charges pièce par pièce & réconciliation exacte

Chaque pièce chauffée $r$ (surface $A_r$, étage $e_r \in \{0,1\}$) reçoit :
1. La fraction de plancher bas (au RDC) et de toiture (dernier niveau du volume) au prorata de sa surface de chevauchement $A_{\text{ov}}/A_{\text{sol,vol}}$,
2. La fraction de chaque façade extérieure touchée (à $\le 0{,}45\text{ m}$), pondérée par $L_{\text{contact}} / (L_{\text{façade}}\cdot N_{\text{niv}})$,
3. Les déperditions et apports solaires exacts de chaque fenêtre projetée sur ses murs,
4. Sa quote-part surfacique de ventilation, ponts thermiques et apports internes.

Les charges brutes sont ensuite **recalées exactement** sur les totaux du bilan 3D :
$$\Phi_{\text{hiv},r} = \Phi_{\text{hiv,brut},r}\cdot \frac{\Phi_{\text{tot,3D}}}{\sum_{j}\Phi_{\text{hiv,brut},j}}, \qquad \Phi_{\text{été},r} = \Phi_{\text{été,brut},r}\cdot \frac{\Phi_{\text{froid,pic,3D}}}{\sum_{j}\Phi_{\text{été,brut},j}}$$
$$\Phi_{\text{req,hiv},r} = f_{\text{sec}}\,\Phi_{\text{hiv},r}, \qquad \Phi_{\text{req,été},r} = 1{,}10\,\Phi_{\text{été},r}, \qquad \Phi_{\text{dim},r} = \max(\Phi_{\text{req,hiv},r},\, \Phi_{\text{req,été},r})$$

Lorsqu’une pièce $r$ est partagée entre plusieurs UI, sa charge est répartie au prorata de leur calibre nominal $P_{\text{nom},u} / \sum_{k \ni r} P_{\text{nom},k}$.

### 6.2 Modulation de puissance (Demand Control) & critères de non-surpuissance

Chaque UE et chaque UI dispose d’un taux de modulation maximal $\tau_{\lim} \in [40\%,\; 100\%]$ (`powerLimitPct`) et d’un plancher Inverter $P_{\min}$ (W) :

- **Puissances utiles effectives** :
$$P_{\text{UE,ch,eff}} = P_{\text{UE,ch}}\cdot\frac{\tau_{\text{UE}}}{100}, \qquad P_{\text{UI,eff}} = \begin{cases} \min\!\left(P_{\text{UI}}\dfrac{\tau_{\text{UI}}}{100},\; P_{\text{UE,ch,eff}}\right) & \text{en monosplit} \\[8pt] P_{\text{UI}}\dfrac{\tau_{\text{UI}}}{100} & \text{en multisplit} \end{cases}$$
- **Plancher effectif anti-courts-cycles d’une UI** :
$$P_{\min,\text{base}} = \begin{cases} \max(P_{\min,\text{UI}},\; 0{,}65\,P_{\min,\text{UE}}) & \text{multisplit} \\ P_{\min,\text{UI}} & \text{monosplit} \end{cases}$$
$$P_{\min,\text{eff}} = \min\!\Big(0{,}5\,P_{\text{UI,eff}}\cdot 1000,\;\; P_{\min,\text{base}}\big(0{,}65 + 0{,}35\,\tau_{\text{comb}}\big)\Big)$$
- **Critères d’alerte dimensionnement & non-surpuissance** :
  - **UI** : taux de couverture $r_{\text{cov}} = \dfrac{1000\,P_{\text{UI,eff}}}{\Phi_{\text{dim,zone}}}$. Critique si $r_{\text{cov}} < 0{,}88$ (sous-dimensionnement) ; alerte surpuissance/court-cycle si $r_{\text{cov}} > 2{,}20$ **ou** ($A_{\text{zone}} \le 14\text{ m}^2$ et $P_{\min,\text{eff}} > 1{,}65 \times 0{,}40\,\Phi_{\text{hiv,zone}}$).
  - **UE** : ratio de charge $r_{\text{UE}} = \dfrac{P_{\text{UE,ch,eff}}}{\Phi_{\text{req,hiv,UE}}/1000}$ et foisonnement $F_{\text{UE}} = \dfrac{\sum P_{\text{UI,eff}}}{P_{\text{UE,ch,eff}}}$.
    - Sous-dimensionnement critique si $r_{\text{UE}} < 0{,}85$.
    - Alerte **Surpuissance UE** si $r_{\text{UE}} > 1{,}75$ ou ($r_{\text{UE}} > 1{,}45$ et $P_{\min,\text{UE}} > 1{,}65 \times 0{,}40\,\Phi_{\text{hiv,UE}}$).
    - Alerte **Foisonnement élevé** si $F_{\text{UE}} > 1{,}35$.
- **Auto-modulation optimale** : calcule le plus petit multiple de $5\%$ dans $[40\%, 100\%]$ vérifiant $P_{\text{nom}}\cdot\tau/100 \ge 1{,}15\,\Phi_{\text{cible}}$ (en respectant $F_{\text{UE}} \le 1{,}30$ côté UE).

### 6.3 Liaisons frigorifiques, condensats, court-circuit VMC & score qualité

- **Longueur de liaison frigo** (trajet en L horizontal + dénivelé + $1{,}5\text{ m}$ de raccordements) :
$$L_{\text{frigo}} = |x_{\text{UI}} - x_{\text{UE}}| + |z_{\text{UI}} - z_{\text{UE}}| + |y_{\text{UI}} - y_{\text{UE}}| + 1{,}5 \quad [\text{m}]$$
  Alerte avertissement si $L_{\text{frigo}} > 15\text{ m}$ (ou $\Delta h > 10\text{ m}$), critique si $L_{\text{frigo}} > 25\text{ m}$.
- **Court-circuit flux VMC** : détecté si une bouche d’extraction est à distance $d \le \min(4{,}0\text{ m},\; L_{\text{portée}})$ dans l’axe du soufflage ($\vec{u}_{\text{jet}}\cdot\vec{u}_{\text{ext}} \ge 0{,}85$, soit cône $\pm 31{,}8^\circ$).
- **Score qualité global /100** :
$$S_{100} = \operatorname{clamp}_{[15;\,100]}\!\Big(\operatorname{round}\big(100 - 18\,N_{\text{crit}} - 6\,N_{\text{warn}} - 0{,}35\max(0,\; L_{\text{frigo,tot}} - 35)\big)\Big)$$

---

## 7. Simulation 2,5D des Flux d’Air (PAC + VMC), Portée Thermique & Effet Cheminée

**Module source** : `src/engine/airflowSimulation.ts`

La simulation résout en temps réel les champs couplés de vitesse et de température sur une grille cartésienne 2D de pas $\Delta x = 0{,}35\text{ m}$ par étage, étendue en **2,5D** par couplage vertical RDC ↔ R+1 via la cage d’escalier.

### 7.1 Perméabilités des interfaces (cloisons, portes ouvertes, portes fermées)

Chaque arête entre deux cellules voisines reçoit deux perméabilités adimensionnelles ($p_{\text{vmc}}$ pour l’écoulement de balayage VMC, $p_{\text{th}}$ pour l’échange thermique) :

| Interface traversée | $p_{\text{vmc}}$ | $p_{\text{th}}$ | Signification physique (base $G_0 = 850\text{ W/K}$) |
| :--- | :---: | :---: | :--- |
| Volume ouvert / Passage ouvert (`open_arch`) | $1{,}00$ | $1{,}00$ | Brassage turbulent libre ($850\text{ W/K}$ par face) |
| Porte battante **ouverte** | $0{,}95$ | $0{,}09$ | Convexion naturelle porte $0{,}83\text{ m}$ ($\approx 230\text{ W/K}$ cumulés) |
| Porte battante **fermée** | $0{,}55$ | $0{,}006$ | Détalonnage air VMC conservé ; échanges thermiques $\approx 15\text{ W/K}$ |
| Cloison pleine (Placo $72\text{ mm}$) | $0{,}00$ | $0{,}0016$ | Imperméable à l’air ; conduction pure $U\cdot h\cdot\Delta x \approx 1{,}35\text{ W/K}$ |

### 7.2 Champ de vitesse VMC (Potentiel de Darcy 2D)

Les entrées d’air des menuiseries injectent une source positive $S_i = +Q_{\text{entrée}}$ et les bouches d’extraction VMC (ou la cage d’escalier en relais) prélèvent $S_i = -\frac{\sum Q_{\text{entrée}}}{N_{\text{ext}}}$. On résout l’équation elliptique discrète par sur-relaxation successive (SOR, $\omega_{\text{SOR}} = 1{,}45$, 95 itérations) :
$$\sum_{j \in \mathcal{N}(i)} p_{\text{vmc},ij}\,(\phi_i - \phi_j) = 0{,}25\,S_i, \qquad \vec{v}_{\text{vmc}} = -\frac{0{,}018}{\Delta x}\,\nabla_p \phi$$

### 7.3 Champ de vitesse PAC (Jet directionnel + recirculation convective)

1. **Jet direct avec lancer de rayon** : depuis chaque UI (vitesse d’éjection $v_0 = 2{,}2 + \min(2{,}0,\, 0{,}35\,P_{\text{UI}})$ en mural/console, $1{,}4\text{ m/s}$ en gainable), l’atténuation $\tau_{\text{ray}}$ multiplie les $p_{\text{th}}$ rencontrés le long du segment (coupé à $0$ si $p_{\text{th}} < 0{,}05$, donc bloqué par cloisons et portes fermées). Dans un cône d’ouverture $\cos\alpha \ge 0{,}35$ :
$$w_{\text{ang}} = \left(\frac{\cos\alpha - 0{,}35}{0{,}65}\right)^{1{,}3}, \qquad \|\vec{v}_{\text{jet}}\| = v_0\,w_{\text{ang}}\,e^{-d / (0{,}55\,L_{\text{max}})}\,\tau_{\text{ray}}$$
   Le dépôt thermique normalisé suit $w_{\text{dep}} = (0{,}35 + w_{\text{ang}})\,e^{-d/(0{,}48\,L_{\text{max}})}\,\tau_{\text{ray}}$, avec $\sum_i w_{\text{dep},i} = 1$.
2. **Recirculation secondaire contournant les cloisons** : un potentiel convectif $\phi_{\text{jet}}$ est diffusé depuis le cœur du jet ($\phi = 1$) avec facteur de dissipation $0{,}96$ à travers $p_{\text{th}}$, ajoutant une composante de retour $-\nabla\phi_{\text{jet}}$ qui franchit les portes ouvertes hors axe.

### 7.4 Équation thermique stationnaire, thermostat critique et multigrille 2 niveaux

- **Conservation exacte des pertes/apports** : dans chaque pièce $r$, les cellules périmétriques reçoivent un poids $1{,}75$ (vs $0{,}85$ au centre, renforcé de $+1{,}2\,Q_{\text{entrée}}/30$ sous les entrées d’air), puis sont normalisées afin que $\sum_{i \in r} Q_{\text{env},i} = \Phi_r$ exactement (zéro double comptage). La conductance vers l’extérieur de la cellule $i$ vaut :
$$G_{\text{ext},i} = \frac{|Q_{\text{env},i}|}{|T_{\text{cons}} - T_{\text{ext}}|}$$
- **Conductance inter-cellules (diffusion turbulente + advection amont *upwind*)** :
$$G_{\text{diff},ij} = G_0\,p_{\text{th},ij}\cdot\begin{cases} 1 + \min(3{,}5,\; 2{,}5\,W_{\text{jet},i}) & \text{si } p_{\text{th},ij} > 0{,}05 \\ 1 & \text{sinon} \end{cases}$$
$$G_{\text{adv},ij} = \min\!\big(480,\; 0{,}25\,\rho_{\text{air}}c_p h_{\text{sp}}\,\max(0, v_{j\to i})\,\Delta x\,\min(1,\,6\,p_{\text{th},ij})\big)$$
- **Équation d’équilibre de la cellule $i$** (résolue sur 180 itérations SOR $\omega = 1{,}42$) :
$$T_i^{\text{GS}} = \frac{\sum_{j \in \mathcal{N}(i)} (G_{\text{diff},ij} + G_{\text{adv},ij})\,T_j + G_{\text{ext},i}\,T_{\text{ext}} + Q_{\text{PAC},i}}{\sum_{j \in \mathcal{N}(i)} (G_{\text{diff},ij} + G_{\text{adv},ij}) + G_{\text{ext},i}}$$
- **Correction grossière multigrille par pièce** (toutes les 5 itérations) : ajuste uniformément $T_i \leftarrow T_i + 0{,}48\,\frac{\Phi_{\text{net},r}}{\sum G_{\text{sortant},r}}$ (borné à $\pm 1{,}8\text{ K}$) pour garantir une convergence énergétique exacte même dans les petites pièces portes fermées.
- **Régulation thermostatique à amortissement critique** (toutes les 3 itérations) :
  Le gain proportionnel de chaque UI est normalisé par la conductance réelle de la zone desservie afin d’éviter toute oscillation même avec un split puissant dans une petite chambre :
$$K_u = \operatorname{clamp}_{[0{,}008;\,0{,}12]}\!\left(\frac{1{,}4\sum_{i\in \mathcal{Z}_u} G_{\text{ext},i}}{P_{\max,u}}\right)$$
$$m_u \leftarrow \operatorname{clamp}_{[0;\,1]}\!\Big(m_u + K_u\big(e_{\text{zone}} - 3\,e_{\text{sur-confort}}\big)\Big)$$
  où $e_{\text{sur-confort}}$ limite strictement le dépassement dans la pièce de pose à $+0{,}6^\circ\text{C}$ en mono-pièce (avec coupure rapide au-delà de $+1{,}2^\circ\text{C}$) et $+3{,}0^\circ\text{C}$ en diffusion multi-pièces.

### 7.5 Couplage 2,5D RDC ↔ R+1 : Effet cheminée par la cage d’escalier

Lorsque le bâtiment possède un étage R+1 relié par une trémie d’escalier de surface libre $A_{\text{trémie}}$ et de hauteur inter-étages $\Delta z = h_{\text{sp}} + 0{,}25\text{ m}$, la fonction `runCoupledHouseAirflowSimulation` couple les deux grilles 2D (RDC et R+1) par un point fixe sous-relaxé (jusqu’à 6 passes, critère de convergence $< 8\text{ W}$).

L’écart moteur intègre le biais de stratification en plafond du RDC ($\Delta T_{\text{plaf}} = +1{,}0^\circ\text{C}$ en chauffage, $-0{,}4^\circ\text{C}$ en climatisation si le RDC dispose d’UI) :
$$\Delta T_{\text{eff}} = T_{\text{esc,RDC}} + \Delta T_{\text{plaf}} - T_{\text{esc,R+1}}, \qquad T_m = 273{,}15 + \frac{T_{\text{esc,RDC}} + T_{\text{esc,R+1}}}{2}$$

Le débit convectif d’Archimède $Q_{\text{arch}}$ ($\text{m}^3/\text{s}$) suit la corrélation asymétrique de Brown & Solvason / Riffat ($C_d = 0{,}22$, $g = 9{,}81\text{ m/s}^2$, $\rho c_p = 1\,206\text{ J/(m}^3\cdot\text{K)}$) :
$$Q_{\text{arch}} = \begin{cases} C_d\,A_{\text{trémie}}\sqrt{\dfrac{g\,\Delta z\,\Delta T_{\text{eff}}}{T_m}} & \text{si } \Delta T_{\text{eff}} > 0{,}05\text{ K (tirage ascendant instable } \propto \Delta T^{3/2}\text{)} \\[10pt] 0{,}15\,C_d\,A_{\text{trémie}}\sqrt{\dfrac{g\,\Delta z\cdot 0{,}3}{T_m}} & \text{si } \Delta T_{\text{eff}} < -0{,}05\text{ K (stratification stable bloquante)} \\[8pt] 0 & \text{sinon} \end{cases}$$

Le flux thermique vertical net transféré du RDC vers le R+1 combine cette flottabilité et l’advection sensible du déséquilibre VMC inter-étages $Q_{\text{vmc},0\to 1}$ ($\text{m}^3/\text{h}$) :
$$\Phi_{\text{RDC}\to\text{R+1}} = \operatorname{clamp}_{[-3500;\,+3500]}\!\Big(\rho c_p\,Q_{\text{arch}}\,\Delta T_{\text{eff}} + 0{,}34\,|Q_{\text{vmc},0\to 1}|\,(T_{\text{esc,RDC}} - T_{\text{esc,R+1}})\Big) \quad [\text{W}]$$

La conservation d’énergie est exacte : $-\Phi_{\text{RDC}\to\text{R+1}}$ est prélevé uniformément sur la cage d’escalier du RDC et $+\Phi_{\text{RDC}\to\text{R+1}}$ est injecté sur le palier R+1 (à la fois dans le solveur fin SOR et dans la correction multigrille grossière). En hiver, la chaleur du RDC monte naturellement chauffer le R+1 ; en été, l’air frais du RDC reste piégé en bas par stratification stable.

---

## 8. Interprétation Automatique des Fonds de Plan Image

**Module source** : `src/engine/blueprintAnalyzer.ts`

Le traitement s’exécute 100 % localement sur le navigateur :

1. **Projection affine image ↔ monde** : transformation bidirectionnelle entre $(u,v)\in[0,1]^2$ et $(x,z)$ incluant l’échelle $W_{\text{plan}}$, le ratio d’aspect, le miroir horizontal éventuel, la rotation $\theta_{\text{plan}}$ et le décalage $(x_0, z_0)$.
2. **Binarisation & débruitage** : les pixels de luminance inférieure au seuil `wallThreshold` (défaut $155/255$) forment le masque brut de murs, filtré en supprimant tout pixel ayant moins de 2 voisins actifs dans son 8-voisinage.
3. **Fermeture morphologique séparable des baies de portes** : dilatation séparable horizontale puis verticale de rayon $r_{\text{px}} = \operatorname{round}(0{,}45\text{ m}\times \text{px/m})$, refermant les ouvertures de portes jusqu’à $\approx 0{,}95\text{ m}$ pour isoler les pièces.
4. **Extraction de pièces (BFS) & aimantation** : parcours en largeur des composantes connexes libres ne touchant pas le bord image (surface $\ge 2{,}2\text{ m}^2$), conversion en rectangles `RoomZone`, aimantation des arêtes adjacentes à $\le 0{,}35\text{ m}$, puis détection des portes par analyse de la continuité des pixels muraux le long de chaque cloison partagée.

---

## 9. Sélection de Matériel Commercial (Daikin & Hitachi R-32)

**Module source** : `src/data/pacHardwareCatalog.ts`

### 9.1 Correspondance UI et UE

- **Sélection UI** : parmi les références compatibles de la marque, du même type (`wall_split`, `console`, `ducted`) et autorisées pour la topologie (les modèles `multiOnly` tels que `CTXM15A` sont exclus en monosplit), le moteur minimise le score :
$$J_{\text{UI}} = \begin{cases} (P_{\text{froid,spec}} - P_{\text{UI,eff}}) & \text{si } P_{\text{froid,spec}} \ge P_{\text{UI,eff}} \\ 1{,}45\,|P_{\text{froid,spec}} - P_{\text{UI,eff}}| & \text{sinon} \end{cases} + 1{,}2\,\max\!\big(0,\; \Phi_{\text{req,hiv}} - P_{\text{chaud,spec}}\big)$$
- **Sélection UE** :
  - En **monosplit** : appairage direct avec le groupe extérieur officiel de la référence UI retenue (`RXM-A`, `RXTM-R`, `RAC-VJ..WHAE`, `RAC-XJ..WHAE`, `RAC-FXE`, `RAC-NPE`).
  - En **multisplit** (`MXM-A` Daikin, `RAM-G..N..HAE` Hitachi *airHome Multi Pro*) : choix du plus petit groupe vérifiant simultanément $N_{\text{ports}} \ge N_{\text{UI}}$, foisonnement $\frac{\sum P_{\text{froid,UI}}}{P_{\text{froid,UE}}} \le F_{\max}$ ($1{,}45$), puissance nominale $\ge P_{\text{cible}}$ et maintien de puissance à $T_{\text{base}}$.

### 9.2 Interpolation de puissance grand froid et rendements globaux

- **Puissance calorifique estimée à la température de base $T_{\text{base}}$** (à partir de $P_{+7}$ nominal et $P_{-7}$ fiche constructeur) :
$$P(T_{\text{base}}) = \begin{cases} P_{+7} & \text{si } T_{\text{base}} \ge 7^\circ\text{C} \\[6pt] P_{+7} - \dfrac{7 - T_{\text{base}}}{14}\,(P_{+7} - P_{-7}) & \text{si } -7^\circ\text{C} \le T_{\text{base}} < 7^\circ\text{C} \\[8pt] P_{-7}\cdot\max\!\big(0{,}60,\; 1 - k_{\text{froid}}\,(-7 - T_{\text{base}})\big) & \text{si } T_{\text{base}} < -7^\circ\text{C} \end{cases}$$
  avec $k_{\text{froid}} = 0{,}008\text{ K}^{-1}$ sur les gammes *Optimised Heating* ($-25^\circ\text{C}$) et $0{,}022\text{ K}^{-1}$ sur les groupes standards ($-15^\circ\text{C}$ / $-20^\circ\text{C}$).

- **SCOP et SEER globaux pondérés par puissance nominale** :
$$\text{SCOP}_{\text{global}} = \frac{\sum_k \text{SCOP}_k\,P_{\text{ch},k}}{\sum_k P_{\text{ch},k}}, \qquad \text{SEER}_{\text{global}} = \frac{\sum_k \text{SEER}_k\,P_{\text{fr},k}}{\sum_k P_{\text{fr},k}}$$
- **Plage de modulation globale affichée** :
$$\text{Plage}_{\text{tot}} = \left[\min_k P_{\min,k},\;\; \sum_k P_{\max,k}\right] \quad [\text{kW}]$$
  reflétant le plancher minimal lorsqu’une seule UE fonctionne en mi-saison jusqu’à la puissance de pointe cumulée en plein hiver / canicule.

---

## 10. Exemple Numérique Chiffré Pas à Pas : « État actuel (Maison en L) »

Cette étude chiffrée déroule l’intégralité de la chaîne de calcul de **ThermoMaison 3D** sur le scénario actif **« État actuel (Maison en L) »** (Rhône (Lyon), zone **H1c**, altitude 200 m).

### 10.1 Données climatiques et géométrie des volumes

- **Conditions hiver** : $T_{\text{int}} = 20,0\,^\circ\text{C}$, $T_{\text{base}} = -10,0\,^\circ\text{C}$ $\Rightarrow \Delta T = 30,0\text{ K}$, $\text{DJU}_{18} = 2 450$, orientation globale $\psi_{\text{maison}} = 0^\circ$.
- **Conditions été** : profil *Normale 1991–2020 (Zone H1c)*, $T_{\text{ext,été}} = 34,0\,^\circ\text{C}$, consigne $T_{\text{int,été}} = 25,0\,^\circ\text{C}$, $\text{DJC}_{\text{eff}} = 100$, 35 jours climatisés.
- **Totaux chauffés** : $A_{\text{hab}} = 175,0\text{ m}^2$, $V_{\text{chauffé}} = 440,0\text{ m}^3$.

| Volume | Statut | Dimensions $L \times W \times H$ (m) | Niveaux | Surface habitable ($\text{m}^2$) | Volume chauffé ($\text{m}^3$) | Déperdition (W) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Bâtiment principal R+1 | Chauffé | 10,0 × 7,5 × 5,4 | 2 | 150,0 | 375,0 | 2 897 |
| Extension Sud (toit plat) | Chauffé | 5,0 × 5,0 × 3,0 | 1 | 25,0 | 65,0 | 934 |

### 10.2 Paroi opaque type : Façade Nord (Bâtiment principal R+1)

| Couche (Int. → Ext.) | Épaisseur $d_i$ (mm) | $\lambda_{\text{eff}}$ (W/(m·K)) | Résistance $R_i = d_i/\lambda$ ($\text{m}^2\cdot\text{K/W}$) |
| :--- | :---: | :---: | :---: |
| Plaque de plâtre BA13 | 13 | 0,250 | 0,052 |
| Laine de verre performante GR32 (24 kg/m³) | 100 | 0,032 | 3,125 |
| Parpaing creux (bloc béton) | 200 | 0,950 | 0,211 |
| Enduit mortier ciment / crépi extérieur | 20 | 1,150 | 0,017 |

$R_{\text{tot}} = R_{si} + \sum R_i + R_{se} = 0,13 + 3,405 + 0,04 = 3,575\;\text{m}^2\cdot\text{K/W} \implies U = \frac{1}{3,575} = 0,280\;\text{W/(m}^2\cdot\text{K)}$
$H_{T,\text{mur}} = U \cdot A_{\text{opaque}} \cdot b = 0,280 \times 49,20 \times 1,00 = 13,76\;\text{W/K} \implies \Phi_{\text{mur}} = 13,76 \times 30,0 = 413\;\text{W}$
- **Comportement d’été (ISO 13786 + Sol-Air)** : déphasage $\varphi = 7,6\text{ h}$, transmittance périodique $|Y_{12}| = 0,0987\text{ W/(m}^2\cdot\text{K)}$, amortissement $\mu = 2,8$ (64,7 % d’atténuation), $T_{\text{surf,pic}} = 37,0\,^\circ\text{C}$, flux de pointe $\varphi_{\text{pic}} = 2,12\text{ W/m}^2$ ($\Phi_{\text{été}} = 104\text{ W}$).

### 10.3 Toiture principale : Toiture / Plafond (Bâtiment principal R+1)

- **Composition** : Béton armé / Dalle béton (200 mm, $R=0,09$) + Polyuréthane PIR / PUR λ22 (100 mm, $R=4,55$) + Membrane étanchéité EPDM noir (1.5 mm) (5 mm, $R=0,02$).
$R_{\text{tot}} = 0,10 + 4,652 + 0,04 = 4,792\;\text{m}^2\cdot\text{K/W}, \qquad U = 0,209\;\text{W/(m}^2\cdot\text{K)}, \qquad \Phi_{\text{toit}} = 469\;\text{W}$
- **Été (SRI / Sol-Air + ISO 13786)** : absorptance $\alpha_s = 0,94$ (SRI 5), $T_{\text{surf,pic}} = 74,9\,^\circ\text{C}$, déphasage $\varphi = 8,0\text{ h}$, flux entrant $\varphi_{\text{pic}} = 4,82\text{ W/m}^2$ ($\Phi_{\text{toit,été}} = 362\text{ W}$).

### 10.4 Plancher bas sur le sol (ISO 13370) : Bâtiment principal R+1

$B' = \frac{A_{\text{sol}}}{0{,}5\,P} = \frac{75,0}{0{,}5 \times 30,0} = 5,00\;\text{m}$
$R_{\text{eq}} = 2,91\;\text{m}^2\cdot\text{K/W}, \qquad U_{\text{eq}} = 0,344\;\text{W/(m}^2\cdot\text{K)}, \qquad b_{\text{eff}} = 0,66$
$H_{T,\text{sol}} = 0,344 \times 75,0 \times 0,66 = 17,00\;\text{W/K} \implies \Phi_{\text{sol}} = 510\;\text{W}$
- *Détail ISO 13370* : ISO 13370 vide sanitaire (B'=5.0 m) : tampon +0.85 m²·K/W · T° VS grand froid ≈ 0.2°C (b=0.66).

### 10.5 Menuiserie représentative (ISO 10077-1) : Grande baie extension Sud (Façade Sud)

- Dimensions : $3,20\times 2,15\text{ m}$ ($A_w = 6,88\text{ m}^2$), vitrage *Double vitrage VIR Argon (4/16/4)* ($U_g = 1,10$), cadre *Aluminium à rupture de pont thermique* ($U_{f,\text{eff}} = 1,80$, $f_{f,\text{eff}} = 22,0\%$, $\psi_{g,\text{eff}} = 0,050$), volets : **oui ($\Delta R = 0{,}12$)**.
$U_{w,\text{nu}} = \frac{5,37\times 1,10 + 1,51\times 1,80 + 9,45\times 0,050}{6,88} \implies U_w = 1,14\;\text{W/(m}^2\cdot\text{K)}$
$H_{T,w} = 1,14 \times 6,88 \times 1,00 = 7,85\;\text{W/K} \implies \Phi_w = 236\;\text{W}$

### 10.6 Bilan thermique global Hiver (EN 12831 + DJU)

| Poste de déperdition | Coefficient $H$ (W/K) | Déperdition à $T_{\text{base}}$ (W) | Part (%) |
| :--- | :---: | :---: | :---: |
| Murs opaques | 53,6 | 1 607 | 26,7 % |
| Toitures & plafonds opaques | 20,9 | 626 | 10,4 % |
| Planchers bas (ISO 13370) | 21,0 | 630 | 10,5 % |
| Menuiseries (fenêtres, baies, portes) | 32,3 | 968 | 16,1 % |
| Ponts thermiques ($H_\psi$) | 12,8 | 383 | 6,4 % |
| Ventilation + Infiltrations ($Q_{\text{vmc}}=123$, $Q_{\text{inf}}=53\text{ m}^3/\text{h}$) | 59,8 | 1 795 | 29,9 % |
| **TOTAL MAISON** | **200,3** | **6 009** | **100,0 %** |

$G = \frac{200,3}{440,0} = 0,46\;\text{W/(m}^3\cdot\text{K)}, \qquad U_{\text{bât}} = 0,34\;\text{W/(m}^2\cdot\text{K)}, \qquad q_{\text{spec}} = 34,3\;\text{W/m}^2$
$P_{\text{reco}} = f_{\text{sec}} \cdot \Phi_{\text{tot}} = 1,20 \times 6,01 = 7,21\;\text{kW}$
$E_{\text{brut}} = \frac{200,3 \times 2 660 \times 24}{1000} = 12 788\;\text{kWh/an} \implies E_{\text{chauf}} = 0{,}90\,E_{\text{brut}} - 2 614 = 8 895\;\text{kWh/an}$
- **Consommation finale (PAC Air-Air)** : **2 404 kWh élec/an**, soit **601 €/an** et **154 kgCO₂e/an**.

### 10.7 Bilan d’Été & Comparaison des Pics Extrêmes

- **Charge frigorifique de pointe** : $\Phi_{\text{froid,pic}} = 3 413\text{ W}$ $\Rightarrow P_{\text{froid,reco}} = 1{,}10\,\Phi_{\text{froid,pic}} = 3,75\text{ kW}$.
- **Appel de puissance réseau** : en grand froid ($T_{\text{base}} = -10,0\,^\circ\text{C}$), $\text{COP}(T_{\text{base}}) = 2,33 \Rightarrow 2,58\text{ kW élec}$ ; en pic canicule ($34,0\,^\circ\text{C}$), $\text{EER}_{\text{pic}} = 3,87 \Rightarrow 0,88\text{ kW élec}$.

### 10.8 Implantation PAC Air-Air 2D, Modulation & Portée Thermique

| Pièce | Étage | Surface ($\text{m}^2$) | $\Phi_{\text{hiv}}$ (W) | $\Phi_{\text{req,hiv}}$ (W) | $\Phi_{\text{été}}$ (W) | Calibre reco. (kW) | $T_{\text{moy}}$ / $T_{\min}$ simu 2D (°C) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Séjour / Salon | RDC | 29,4 | 984 | 1 180 | 625 | 1,5 | 19,6 / 19,4 |
| Cuisine | RDC | 18,5 | 536 | 643 | 179 | 1,5 | 19,1 / 19,0 |
| Bureau / Entrée | RDC | 12,6 | 533 | 640 | 196 | 1,5 | 19,8 / 19,7 |
| Extension Salon | RDC | 25,0 | 1 231 | 1 477 | 929 | 1,5 | 19,5 / 19,4 |
| Cage d’escalier | RDC | 14,5 | 405 | 486 | 144 | 1,5 | 19,3 / 19,2 |
| Cage d’escalier / Palier | R+1 | 9,2 | 218 | 262 | 120 | 1,5 | 19,8 / 19,7 |
| Chambre Parentale (SO) | R+1 | 10,6 | 364 | 436 | 244 | 1,5 | 20,2 / 20,2 |
| Chambre 2 (SE) | R+1 | 26,9 | 776 | 931 | 510 | 1,5 | 20,1 / 20,1 |
| Chambre 3 / Bureau (NE) | R+1 | 15,1 | 450 | 540 | 209 | 1,5 | 20,4 / 20,1 |
| Salle de bain (NO) | R+1 | 13,2 | 514 | 616 | 258 | 1,5 | 19,0 / 18,9 |

- **Synthèse audit implantation** : **2 UE** (11,6 kW utiles), **6 UI** (9,0 kW utiles), **66,1 m** de liaisons frigo cumulées, **0** pompe(s) de relevage, score qualité **59/100**.
- **Couplage 2,5D effet cheminée (trémie 5,1 m², $\Delta z = 2,75\text{ m}$)** : cage RDC $19,3\,^\circ\text{C}$ → palier R+1 $19,8\,^\circ\text{C}$, flux vertical **↑ +156 W (RDC → R+1)**, régime : *tirage ascendant par flottabilité (864 m³/h)*, transfert VMC inter-étages +15 m³/h.

### 10.9 Correspondance Matériel Commercial (Daikin vs Hitachi R-32)

| Critère | Daikin (*Perfera / MXM-A*) | Hitachi (*airHome 600 / Multi Pro RAM-G*) |
| :--- | :--- | :--- |
| Groupes extérieurs (UE) | `3MXM52A` + `3MXM52A` | `RAM-G55N3HAE` + `RAM-G55N3HAE` |
| Unités intérieures (UI) | `CTXM15A`, `CTXM15A`, `CTXM15A`, `CTXM15A`, `CTXM15A`, `CTXM15A` | `RAK-VJ18RHAE`, `RAK-VJ18RHAE`, `RAK-VJ18RHAE`, `RAK-VJ18RHAE`, `RAK-VJ18RHAE`, `RAK-VJ18RHAE` |
| Puissance chaud nominale (+7 °C) | 13,6 kW | 13,6 kW |
| **Plage modulation chaud (min–max)** | **1,5 – 16,0 kW** | **1,5 – 14,4 kW** |
| Puissance estimée à $T_{\text{base}}$ (-10 °C) | 9,5 kW | 9,7 kW |
| SCOP / SEER pondérés | **4,65** (A++) / **8,6** (A+++) | **4,60** (A++) / **8,5** (A+++) |

---

## 11. Limites du Modèle & Bonnes Pratiques d’Interprétation

- **Tables de combinabilité multisplit** : les puissances exactes min/nom/max par combinaison précise d’UI doivent être confirmées sur les logiciels constructeurs (*Daikin Pro*, *Hitachi Hi-Toolkit*).
- **Modèle aéraulique 2,5D** : la simulation résout chaque étage en régime stationnaire 2D et couple le RDC au R+1 par effet cheminée dans la cage d’escalier (flottabilité asymétrique + transfert VMC), mais ne réalise pas de CFD 3D complète de la stratification verticale sol/plafond au sein de chaque pièce ni des meubles/obstacles bas.
- **Inertie intérieure & apports gratuits** : en hiver, les apports internes sont forfaitisés à $10\%$ des pertes brutes ; en été, le comportement dynamique est basé sur les cycles périodiques ISO 13786 (24 h) sans simulation dynamique horaire multizone complète (type STD EnergyPlus).
