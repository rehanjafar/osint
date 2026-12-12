import json, subprocess, pathlib, datetime

def fetch(url):
    return json.loads(subprocess.check_output(['curl','-fsSL','--max-time','60',url]))

def save(a,b):
    assert a['features'] and b['features']
    data=dict(us=a,eu=b, captured=datetime.datetime.now(datetime.timezone.utc).isoformat())
    tmp=pathlib.Path('snapshot.tmp')
    tmp.write_text(json.dumps(data,separators=(',',':')))
    tmp.replace('snapshot.json')

if __name__=='__main__':
    save(fetch('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson'),
         fetch('https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=500&minmag=4.5'))
