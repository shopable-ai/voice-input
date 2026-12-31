#define _DARWIN_C_SOURCE
#include "tinyasr.h"
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <sys/resource.h>
#include <mach/mach.h>

static double now(void){ struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t);return t.tv_sec+t.tv_nsec/1e9; }
static void wait_until(double when){for(;;){ double delay=when-now(); if(delay<=0)return; struct timespec t={(time_t)delay,(long)((delay-(time_t)delay)*1e9)}; nanosleep(&t,NULL); }}
static unsigned long long rss(void){mach_task_basic_info_data_t info; mach_msg_type_number_t n=MACH_TASK_BASIC_INFO_COUNT; if(task_info(mach_task_self(),MACH_TASK_BASIC_INFO,(task_info_t)&info,&n)!=KERN_SUCCESS)return 0; return info.resident_size;}
static unsigned long long peak(void){struct rusage u;return getrusage(RUSAGE_SELF,&u)==0?(unsigned long long)u.ru_maxrss:0;}
static double cpu(void){struct rusage u;if(getrusage(RUSAGE_SELF,&u)!=0)return -1;return u.ru_utime.tv_sec+u.ru_stime.tv_sec+(u.ru_utime.tv_usec+u.ru_stime.tv_usec)/1e6;}
static void event(const char *kind, size_t samples, double elapsed, double actual, double infer, const char *e){
 printf("{\"kind\":\"%s\",\"audio_ms\":%.5f,\"wall_ms\":%.3f,\"sent_ms\":%.3f,\"infer_ms\":%.3f,\"rss_bytes\":%llu,\"peak_rss_bytes\":%llu,\"events\":%s}\n",kind,samples/16.0,elapsed*1000,actual*1000,infer*1000,rss(),peak(),e?e:"null");
 fflush(stdout);
}
int main(int argc,char**argv){
 if(argc<6){fprintf(stderr,"usage: native-stream model vad para beam file...\n");return 2;}
 char err[1024]={0}; unsigned beam=(unsigned)atoi(argv[4]); 
 double t=now();unsigned long long b=rss();
 tinyasr_models*m=tinyasr_load_file(argv[1],argv[2],err,sizeof err);
 if(!m){fprintf(stderr,"load: %s\n",err);return 3;}
 if(!tinyasr_set_para_file(m,argv[3],err,sizeof err)){fprintf(stderr,"para: %s\n",err);return 4;}
 tinyasr_set_threads(m,4);
 printf("{\"kind\":\"load\",\"version\":%u,\"model_chunk_ms\":%u,\"languages\":%u,\"beam\":%u,\"threads\":4,\"model_load_ms\":%.3f,\"baseline_rss_bytes\":%llu,\"loaded_rss_bytes\":%llu,\"peak_rss_bytes\":%llu}\n",tinyasr_version(),tinyasr_chunk_ms(m),tinyasr_lang_count(m),beam,(now()-t)*1000,b,rss(),peak());
 for(int i=5;i<argc;i++){
  FILE*f=fopen(argv[i],"rb");if(!f){perror("open");return 5;}
  fseek(f,0,SEEK_END);long size=ftell(f);rewind(f);
  if(size<=0||size%sizeof(float)){fprintf(stderr,"bad PCM\n");return 6;}
  float*data=malloc(size);if(!data||fread(data,1,size,f)!=(size_t)size)return 7;fclose(f);size_t total=size/sizeof(float);
  tinyasr_session*s=tinyasr_session_new(m,"zh-Hans",now,beam,0,err,sizeof err);if(!s){fprintf(stderr,"session: %s\n",err);return 8;}
  const char*ctx=getenv("TINYASR_CONTEXT_TITLE"); if(ctx&&*ctx)tinyasr_session_set_context(s,ctx,NULL,NULL,0);
  printf("{\"kind\":\"start\",\"name\":\"%s\",\"samples\":%zu,\"duration_s\":%.6f,\"beam\":%u}\n",strrchr(argv[i],'/')?strrchr(argv[i],'/')+1:argv[i],total,total/16000.0,beam);fflush(stdout);
  double start=now(),cpu0=cpu(); size_t count=0;double cumulative=0;
  for(size_t off=0;off<total;off+=640){
   size_t n=total-off<640?total-off:640; double due=(off+n)/16000.0;
   wait_until(start+due);double sent=now(),elapsed=sent-start;
   const char*e=tinyasr_session_push(s,data+off,n);
   double done=now(),inference=done-sent; cumulative+=inference; count++;
   event("chunk",off+n,done-start,elapsed,inference,e);
  }
  double rel=now();const char*e=tinyasr_session_finish(s);double end=now();
  event("finish",total,end-start,rel-start,end-rel,e);
  printf("{\"kind\":\"end\",\"chunks\":%zu,\"release_ms\":%.3f,\"confirmed_ms\":%.3f,\"finish_ms\":%.3f,\"sum_push_infer_ms\":%.3f,\"cpu_seconds\":%.6f,\"rss_bytes\":%llu,\"peak_rss_bytes\":%llu}\n",count,(rel-start)*1000,(end-start)*1000,(end-rel)*1000,cumulative*1000,cpu()-cpu0,rss(),peak());fflush(stdout);
  tinyasr_session_free(s);free(data);
 }
 tinyasr_free(m);return 0;
}
