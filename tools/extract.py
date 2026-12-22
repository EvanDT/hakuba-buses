"""Rebuild the timetable grids from the official PDF using text positions.
usage: python extract.py timetable.pdf grids.json   (needs pymupdf)"""
import json,re,sys
import pymupdf
R={
"V1S":(5,300,181,289),"V1N":(5,300,300,425),"V2S":(300,1190,54,217),"V2N":(300,1190,242,405),
"N1":(5,300,549,592),"T1":(5,300,692,789),"T2":(5,300,811,886),"T3":(5,300,907,995),
"E1":(5,300,1093,1158),"E2":(5,300,1186,1293),"E3":(5,300,1322,1376),"E4":(5,300,1397,1484),
"I1":(303,600,481,524),"I2":(303,600,545,588),"I3":(303,600,610,706),
"H1":(303,600,794,934),"H2":(303,600,955,1096),"H3":(303,600,1117,1192),
"R1":(303,600,1282,1369),"R2":(303,600,1397,1484),
"F1":(601,897,515,590),"F2":(601,897,613,679),"F3":(601,897,700,777),"F4":(601,897,799,865),"F5":(601,897,886,973),"F6":(601,897,995,1050),
"L1N":(601,897,1117,1149),"L1S":(601,897,1160,1193),"O1A":(601,897,1254,1351),"O1B":(601,897,1362,1459),
"G1":(899,1190,505,603),"G2":(899,1190,624,710),"G3":(899,1190,731,796),"G4":(899,1190,817,882),"G5":(899,1190,903,979),"G6":(899,1190,999,1086),"G7":(899,1190,1107,1215),"G8":(899,1190,1236,1312),"G9":(899,1190,1332,1430),
"GO":(5,300,1589,1677),"KN":(303,600,1590,1676)}
CJK=re.compile(r"[\u3040-\u30ff\u4e00-\u9fff]")
def main(pdf,out):
    p=pymupdf.open(pdf)[0]; toks=[]; lines=[]
    for b in p.get_text("rawdict")["blocks"]:
        for l in b.get("lines",[]):
            ch=[c for s in l["spans"] for c in s["chars"]]
            t="".join(c["c"] for c in ch)
            if t.strip(): lines.append((l["bbox"],t.strip()))
            for m in re.finditer(r"\d{1,2}[:：]\d{2}|[▲●]",t):
                if m[0]=="●" and len(t.strip())>2 and "★" in t: continue
                c=ch[m.start():m.end()]
                x=(c[0]["bbox"][0]+c[-1]["bbox"][2])/2; y=(c[0]["bbox"][1]+c[-1]["bbox"][3])/2
                v=m[0].replace("：",":")  # dashes mean "does not stop", so they are ignored
                toks.append((x,y,v))
    G={}
    for n,(x0,x1,y0,y1) in R.items():
        T=[t for t in toks if x0<=t[0]<x1 and y0<=t[1]<y1]
        N=sorted(((b[1]+b[3])/2,b[0],t) for b,t in lines if x0<=b[0]<x1 and y0-3<=(b[1]+b[3])/2<y1 and re.search("[A-Za-z]{2}",t) and not CJK.search(t) and "★" not in t and not re.match("Dep|Arr",t))
        rows=[[y+2.2,t,{}] for y,_,t in N]
        xs=[]
        for x,_,_ in sorted(T):
            if xs and x-xs[-1][-1]<5: xs[-1].append(x)
            else: xs.append([x])
        cx=[sum(a)/len(a) for a in xs]
        for x,y,v in T:
            r=min(rows,key=lambda r:abs(r[0]-y)); k=min(range(len(cx)),key=lambda k:abs(cx[k]-x))
            r[2].setdefault(k,[]).append((y,v))
        G[n]={"cols":[round(c) for c in cx],"rows":[[t,[" ".join(v for _,v in sorted(d.get(k,[]))) for k in range(len(cx))]] for _,t,d in rows]}
    G["_ja"]={t:next((u for c,d,u in sorted((((b[1]+b[3])/2),b[0],u) for b,u in lines if CJK.search(u)) if abs(d-x)<3 and 2<c-y<6),"") for (y,x,t) in {(((b[1]+b[3])/2),b[0],t) for b,t in lines if re.search("[A-Za-z]{2}",t) and not CJK.search(t)}}
    json.dump(G,open(out,"w"),ensure_ascii=False,indent=0)
    return G
if __name__=="__main__":
    G=main(*sys.argv[1:3])
    for n,g in G.items():
        if n[0]=='_': continue
        blanks=sum(c=="" for _,r in g["rows"] for c in r)
        print("##",n,len(g["rows"]),"x",len(g["cols"]),"blank",blanks)
        if len(sys.argv)>3 and n in sys.argv[3].split(","):
            for t,r in g["rows"]: print("  ",t[:34].ljust(34)," ".join(c or "_" for c in r))
