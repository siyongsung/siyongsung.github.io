# siyongsung.github.io

Siyong Sung의 포트폴리오 사이트입니다. 빌드 과정 없이 HTML 파일을 그대로 올려서 쓰는 사이트입니다.

## 파일 구성

| 파일 | 내용 |
| --- | --- |
| `index.html` | 첫 페이지 (첫 화면, thesis 요약, hands-on, About Me, 연락처) |
| `thesis.html` | Wind-preview NMPC 프로젝트 상세 |
| `cessna.html` | Cessna avionics suite overhaul |
| `engine.html` | Six-cylinder aircraft engine overhaul |
| `assets/css/site.css` | 색, 글꼴, 배치 |
| `assets/js/site.js` | 영상 재생 창, 막대 그래프 움직임 |
| `assets/js/lab.js` | 첫 페이지의 3D 실험실 장면 (WebGL, 외부 라이브러리 없음) |
| `assets/js/lab-data.js` | 그 장면이 재생하는 12.8 m/s 비행 두 개의 데이터 |
| `assets/img/` | 사진과 그림 |
| `assets/pdf/resume.pdf` | Résumé |
| `assets/fonts/` | 글꼴 파일 (B612, SIL Open Font License) |

## 고치는 법

- 글 고치기: 해당 `.html` 파일을 열고 연필 아이콘을 눌러 글자만 바꾼 뒤 Commit changes.
  `<`와 `>` 사이에 있는 것은 건드리지 않습니다.
- 맨 위 메뉴: 네 페이지(`index.html`, `thesis.html`, `cessna.html`, `engine.html`)에 같은 줄이 하나씩 있습니다.
  `About<span class="top__more"> Me</span>`의 ` Me`는 폭 400 px 이하인 폰에서는 숨겨져 "About"으로 보입니다 (이름과 메뉴가 두 줄로 밀리지 않게).
- 첫 화면 문장: `index.html`의 `<h1>` 안에 있습니다. 색이 들어간 단어는 `<span class="hl ...">`와 `</span>` 사이, 회색 부분은 `<span class="dim">` 안의 글자입니다.
- 첫 화면 밑의 경로 네 칸: `index.html`의 `path__list` 안에 한 줄에 한 칸씩 있습니다 (연도, 제목, 설명 순서).
  컴퓨터 화면에서는 스크롤 없이 다 보이도록 버튼 밑의 빈칸 안으로 반쯤 올려 두었습니다 (`site.css`의 `.hero + .path`).
- 사진 바꾸기: `assets/img/`에 같은 이름의 파일을 올리면 바뀝니다.
  첫 화면 사진(`fanwall.jpg`)은 예외입니다. 컴퓨터 화면에서 드론이 팬 월 왼쪽 끝과 화면 오른쪽 끝의 한가운데에 오도록,
  사진 속 드론 위치(가로 46.6 %, 세로 75 %)와 팬 월 왼쪽 끝 위치(가로 8.07 %)를 `site.css`의 `.hero` 안에 숫자로 적어 두었습니다.
  다른 사진으로 바꾸면 이 숫자도 그 사진에 맞게 바꿔야 합니다. 캡션은 드론 바로 밑 가운데에 옵니다.
- Résumé 바꾸기: `assets/pdf/`에 `resume.pdf`라는 이름으로 올립니다.
- 올린 뒤 1~2분 지나면 사이트에 반영됩니다. 바로 안 보이면 Ctrl+Shift+R로 새로고침합니다.

## 그림에 대해

`cascade.svg`는 control cascade 그림(PDF)의 상자, 선, 화살표 위치를 그대로 쓰고
글꼴과 색만 사이트에 맞게 다시 그린 것입니다.

`setup.svg`는 논문 Figure 4.1을 같은 방식으로 다시 그린 것입니다. 옆의 사진(1100 × 1315)과 크기가 같아지도록
세로 화살표 네 군데만 길게 했고, 상자와 글자 크기는 그대로입니다.

`sweep.svg`(넓은 화면)와 `sweep-narrow.svg`(600 px 이하 화면)는 논문 Figure 5.1의 곡선 좌표를 그대로 꺼내서
사이트의 글꼴과 색으로 다시 그린 것입니다. 비행 18회의 선이 하나씩 그대로 들어 있고, 평균이나 smoothing은 없습니다.

## 3D 실험실 장면에 대해

첫 페이지의 3D 장면은 12.8 m/s 비행 두 개(with preview run06, without preview run06)를 실제 속도로 같이 재생합니다.

- 두 기체의 위치(바람 방향, 옆, 높이)와 자세(roll, pitch, yaw)는 모두 flight log 값입니다 (50 Hz, 2.6 s부터 16.0 s까지).
  `assets/js/lab-data.js` 맨 위에 어떤 log인지와 단위가 적혀 있습니다.
- 장면 아래의 선 그래프는 같은 두 비행의 바람 방향 위치 오차(log 값)입니다. 점선이 hover 지점이고, 아래쪽이 바람에 밀린 방향입니다.
  그래프를 누르거나 끌면 그 시각으로 이동합니다.
- 화면에 적힌 28.6 cm와 6.4 cm는 논문 Table 5.1의 세 비행 평균입니다. 재생되는 두 비행의 peak는 29.05 cm와 6.44 cm입니다.
- 기체, fan wall, 거리 2.3 m는 실제 비율입니다. 방 크기와 카메라 위치는 단순화한 것입니다.
- "preview: wind in ..." 표시는 controller의 horizon 2 s 안에 바람 schedule이 들어온 때부터 나옵니다.
- WebGL이 안 되는 브라우저에서는 `assets/img/lab-128.jpg` 그림이 대신 보입니다.
