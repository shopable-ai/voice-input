import {useCallback,useLayoutEffect,useRef,type ComponentRef} from 'react';
import {Platform,type LayoutChangeEvent,type ScrollView} from 'react-native';

export function useVoiceDraftTail(halfScreen:boolean, documentId:string|undefined, voiceOp:string|null|undefined, liveText:string, viewportPadding=0){
 const scroll=useRef<ComponentRef<typeof ScrollView>>(null);
 const size=useRef({viewport:0,content:0});
 const frame=useRef<number|null>(null);

 const cancelScroll=useCallback(()=>{
  if(frame.current!==null)cancelAnimationFrame(frame.current);
  frame.current=null;
 },[]);
 const followAfterLayout=useCallback(()=>{
  if(!halfScreen||frame.current!==null)return;
  frame.current=requestAnimationFrame(()=>{
   frame.current=null;
   const view=scroll.current;
   if(!view)return;
   if(Platform.OS==='web'){
    // The web scroll range includes padding on the outer ScrollView.
    const node=view.getScrollableNode() as unknown as HTMLElement|null;
    if(node&&node.clientHeight>0&&node.scrollHeight>node.clientHeight)view.scrollToEnd({animated:false});
    return;
   }
   const {viewport,content}=size.current;
   if(viewport>viewportPadding&&content>viewport-viewportPadding)view.scrollToEnd({animated:false});
  });
 },[halfScreen,viewportPadding]);
 const onLayout=useCallback(({nativeEvent:{layout}}:LayoutChangeEvent)=>{
  if(size.current.viewport===layout.height)return;
  size.current.viewport=layout.height;
  followAfterLayout();
 },[followAfterLayout]);
 const onContentSizeChange=useCallback((_width:number,height:number)=>{
  if(size.current.content===height)return;
  size.current.content=height;
  followAfterLayout();
 },[followAfterLayout]);

 useLayoutEffect(()=>{
  // Also follow revisions that fit within the existing last line, without a size event.
  followAfterLayout();
  return cancelScroll;
 },[documentId,voiceOp,liveText,followAfterLayout,cancelScroll]);

 return {ref:scroll,onLayout,onContentSizeChange};
}
