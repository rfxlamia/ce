# Input inspection

Read from bytes. Extensions and MIME types are not used.

| Image | format | WxH | color type | bit depth | alpha min/max (below 255) | chunks | bytes | sha256 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| source S1 | png | 1280x1967 | 2 | 8 | no alpha channel | IHDR,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IEND | 35891 | df0182819653ad1846eb28eb8a131497bf708839963165c1207e69cf30d18f4a |
| source S2 | png | 1280x1967 | 2 | 8 | no alpha channel | IHDR,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IEND | 33694 | 159890cba94627baa634c5bd84a898f58be56f351bd65aae3909dfb136364595 |
| source K1 | png | 1280x800 | 2 | 8 | no alpha channel | IHDR,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IEND | 22806 | 0021e967f230040b9b6f2be53012023957786b4619f331caecd31fdd679be417 |
| P1-A | png | 1000x1536 | 6 | 8 | 255/255 (0) | IHDR,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IEND | 78002 | 641317f7e76669cab046127ca769067b3cd097b4253903544aec9a6e140241ef |
| P1-A_prime | png | 1000x1536 | 6 | 8 | 255/255 (0) | IHDR,IDAT,IEND | 41580 | 669b9f0371ead45d2a562b1a1af3111fdb64d63e17498ef82b249a134154fe78 |
| P1-B | png | 1000x1536 | 2 | 8 | no alpha channel | IHDR,IDAT,IEND | 38246 | bcd40b69af70ecd42d3f5faf587bf4c6a239cf634b243a6071c6a037e2cddfa0 |
| P1-C | jpeg | 1000x1536 | 3 components | 8 | no alpha channel | SOI true, EOI true | 36624 | f81757950d86c7462055ec02eed1c408732befa2373dda6a6fd458c5f2569154 |
| N1-A | png | 1000x1536 | 6 | 8 | 255/255 (0) | IHDR,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IEND | 78002 | 641317f7e76669cab046127ca769067b3cd097b4253903544aec9a6e140241ef |
| N1-A_prime | png | 1000x1536 | 6 | 8 | 255/255 (0) | IHDR,IDAT,IEND | 41580 | 669b9f0371ead45d2a562b1a1af3111fdb64d63e17498ef82b249a134154fe78 |
| N1-B | png | 1000x1536 | 2 | 8 | no alpha channel | IHDR,IDAT,IEND | 38246 | bcd40b69af70ecd42d3f5faf587bf4c6a239cf634b243a6071c6a037e2cddfa0 |
| N1-C | jpeg | 1000x1536 | 3 components | 8 | no alpha channel | SOI true, EOI true | 36624 | f81757950d86c7462055ec02eed1c408732befa2373dda6a6fd458c5f2569154 |
| P2-A | png | 1000x1536 | 6 | 8 | 255/255 (0) | IHDR,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IEND | 74661 | e72eac23c807a089947f815fd73c69841fd1faa33fc4f6dd4547a59e7a9bee0d |
| P2-A_prime | png | 1000x1536 | 6 | 8 | 255/255 (0) | IHDR,IDAT,IEND | 38937 | 4537d6e154a67dad8424e13cb7c52aa44de9e025d9284910a97bb9129601a1f0 |
| P2-B | png | 1000x1536 | 2 | 8 | no alpha channel | IHDR,IDAT,IEND | 35404 | 019090c4dd8e3896286487408ee0ce8b80238355626063aadff17ce329f819f5 |
| P2-C | jpeg | 1000x1536 | 3 components | 8 | no alpha channel | SOI true, EOI true | 33436 | f5e600e91499db9c5b20d473e9cb9fa4ba2a17cc288210fcfcad1de49b85b1a1 |
| N2-A | png | 1000x1536 | 6 | 8 | 255/255 (0) | IHDR,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IEND | 74661 | e72eac23c807a089947f815fd73c69841fd1faa33fc4f6dd4547a59e7a9bee0d |
| N2-A_prime | png | 1000x1536 | 6 | 8 | 255/255 (0) | IHDR,IDAT,IEND | 38937 | 4537d6e154a67dad8424e13cb7c52aa44de9e025d9284910a97bb9129601a1f0 |
| N2-B | png | 1000x1536 | 2 | 8 | no alpha channel | IHDR,IDAT,IEND | 35404 | 019090c4dd8e3896286487408ee0ce8b80238355626063aadff17ce329f819f5 |
| N2-C | jpeg | 1000x1536 | 3 components | 8 | no alpha channel | SOI true, EOI true | 33436 | f5e600e91499db9c5b20d473e9cb9fa4ba2a17cc288210fcfcad1de49b85b1a1 |
| K1-Control | png | 1280x800 | 2 | 8 | no alpha channel | IHDR,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IEND | 22806 | 0021e967f230040b9b6f2be53012023957786b4619f331caecd31fdd679be417 |
| K1-A_identity | png | 1280x800 | 6 | 8 | 255/255 (0) | IHDR,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IDAT,IEND | 45706 | 147a0979989e47d4ee896e9ca33b316529a02f2e5460a1a7c000378b21c6558f |

- P1: RGB(A) == RGB(A_prime): true; RGB(A_prime) == RGB(B): true
- N1: RGB(A) == RGB(A_prime): true; RGB(A_prime) == RGB(B): true
- P2: RGB(A) == RGB(A_prime): true; RGB(A_prime) == RGB(B): true
- N2: RGB(A) == RGB(A_prime): true; RGB(A_prime) == RGB(B): true
