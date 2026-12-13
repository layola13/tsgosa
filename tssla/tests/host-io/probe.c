#include <stdio.h>
#include <string.h>
#include <stdint.h>
#include <stdlib.h>
#include <time.h>
static double now(){struct timespec t;clock_gettime(CLOCK_MONOTONIC,&t);return t.tv_sec+t.tv_nsec/1e9;}
static unsigned char fold(unsigned char b){return (b>='A'&&b<='Z')?b+32:b;}
int main(){
 size_t n=100000000; unsigned char *d=malloc(n);
 const char *miss="0123456789 lorem ipsum dolor sit amet, consectetur adipiscing elit. 1234567890";
 for(size_t i=0;i<n;i+=80){memcpy(d+i,"needle-xyz",10);memcpy(d+i+10,miss+10,69);d[i+79]='\n';}
 const char *pat="NEEDLE-XYZ"; size_t plen=10;
 for(int mode=0;mode<4;mode++){
  double best=1e9; long hits=0;
  for(int r=0;r<5;r++){double t0=now();hits=0;size_t pos=0;
   while(pos<n){
    // dual memchr for '-' (best, non-alpha: single)
    unsigned char *h=memchr(d+pos+6,'-',n-pos-6); if(!h)break; size_t cand=h-d-6;
    int ok=0;
    if(mode==0){ok=1;for(size_t j=0;j<plen;j++)if(fold(d[cand+j])!=fold(pat[j])){ok=0;break;}}
    else if(mode==1){uint64_t a,b,c,e;memcpy(&a,d+cand,8);memcpy(&b,pat,8);memcpy(&c,d+cand+2,8);memcpy(&e,pat+2,8);
      ok=((a|0x2020202020202020ULL)==(b|0x2020202020202020ULL))&&((c|0x2020202020202020ULL)==(e|0x2020202020202020ULL));}
    else if(mode==2){ok=memcmp(d+cand,"needle-xyz",10)==0;}
    else {unsigned char *h2=memmem(d+pos,n-pos,"needle-xyz",10); if(!h2)break; cand=h2-d; ok=1;}
    if(ok){hits++;pos=cand+80;}else pos=cand+1;
   }
   double dt=now()-t0; if(dt<best)best=dt;}
  printf("mode%d best %.2fms hits %ld\n",mode,best*1e3,hits);
 }
 // sci-r hint sample cost: rare_pick sample over 19K file, best byte 'c' in allocator
 unsigned char *f=malloc(20000); for(int i=0;i<20000;i++)f[i]="allocator pub fn error"[i%22];
 double best=1e9; long cnt=0;
 for(int r=0;r<200;r++){double t0=now();cnt=0;size_t p=0;while(p<20000){unsigned char*h=memchr(f+p,'c',20000-p);if(!h)break;cnt++;p=h-f+1;if(cnt>128)break;}double dt=now()-t0;if(dt<best)best=dt;}
 printf("sample19K best %.3fms cnt %ld\n",best*1e3,cnt);
 return 0;
}
