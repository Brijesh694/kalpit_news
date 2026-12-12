"""Run in a separate process from the project root with python -m scripts.website_checks."""
import os, tempfile, secrets, re
if __name__ != "__main__":
    raise ImportError("Run this isolated check as a module")
from pathlib import Path
from unittest.mock import patch
from xml.etree import ElementTree
from fastapi.testclient import TestClient
with tempfile.TemporaryDirectory() as folder, patch('socket.create_connection',side_effect=RuntimeError('offline')):
    os.environ.update(APP_ENV='testing',SEED_DEMO_ARTICLES='false', DATABASE_URL='sqlite:///'+Path(folder,'test.db').as_posix(),JWT_SECRET_KEY=secrets.token_hex(32),SMTP_HOST='',SMTP_USER='',SMTP_PASS='')
    from app.main import app, SessionLocal, settings
    from app.database.models import AdminUser
    from app.api.routes.auth import admin_session
    from starlette.requests import Request
    from starlette.responses import Response
    assert settings.APP_ENV=='testing' and settings.DATABASE_URL==os.environ['DATABASE_URL']
    failed=[]; results=[]
    from app.database.session import engine
    from contextlib import ExitStack
    with ExitStack() as cleanup:
        cleanup.callback(engine.dispose)
        with TestClient(app,raise_server_exceptions=False) as c:
            def check(path,status=200,method='GET',**kw):
                r=c.request(method,path,**kw)
                if r.status_code!=status: failed.append((path,status,r.status_code))
                results.append(r.status_code)
                return r
            from app.database.models import NewsArticle
            from app.utils.timeutil import utcnow
            with SessionLocal() as db:
                db.add(NewsArticle(slug='qa-example',article_code='QA001',title='QA article',content='Local sample',summary='Summary',published_at=utcnow(),status='PUBLISHED'))
                db.commit()
            home=check('/')
            check('/latest')
            check('/app')
            check('/category/qa-nonexistent',404)
            check('/news/qa-nonexistent',404)
            check('/api/v1/articles/slug/qa-nonexistent',404)
            assert 'noindex' in check('/admin').text
            print('headers present:',[h for h in ['content-security-policy','x-content-type-options','strict-transport-security','x-frame-options'] if h in home.headers])
            for url in re.findall(r'(?:href|src)="(/assets/[^"]+)"',home.text): check(url)
            for url in ['/admin','/robots.txt','/ads.txt','/llms.txt','/site.webmanifest','/favicon.ico','/api/v1/health','/api/v1/site-settings','/api/v1/topics/categories','/api/v1/publish/feed','/api/v1/publish/stats']: check(url)
            ElementTree.fromstring(check('/sitemap.xml').content)
            articles=check('/api/v1/articles').json()['articles']
            print('articles',len(articles))
            if articles:
                slug=articles[0]['slug']
                check('/news/'+slug)
                check('/api/v1/articles/slug/'+slug)
            assert 'qa-example' in check('/sitemap.xml').text
            check('/api/v1/articles?category=India')
            check('/api/v1/articles?limit=1&offset=0')
            check('/api/v1/articles?limit=501',422)
            check('/api/v1/articles?offset=-1',422)
            check('/api/v1/articles?status=DRAFT',401)
            assert check('/api/v1/auth/reader/me').json()=={'user':None}
            path='/api/v1/admin/article-source-requests'
            check(path,401)
            check('/api/v1/health/admin',401)
            check('/api/v1/source-requests',422,'POST',json={})
            check('/api/v1/articles?status=ALL',401)
            for role in ['VIEWER','EDITOR']:
                with SessionLocal() as db:
                    user=AdminUser(username=role.lower(),role=role,is_active=True,password_hash='unused')
                    db.add(user)
                    db.commit()
                    resp=Response()
                    admin_session(db,user,Request(dict(type='http',headers=[],client=('127.0.0.1',80))),resp)
                    c.cookies.clear()
                    key,value=resp.headers['set-cookie'].split(';')[0].split('=',1)
                    c.cookies.set(key,value)
                check(path)
                check('/api/v1/articles?status=ALL')
                check('/api/v1/publish/review-queue')
                item=check(path,403 if role=='VIEWER' else 201,'POST',json=dict(email='qa@example.org',notes='test'))
                if item.status_code==201:
                    check(path,422,'POST',json=dict(email='qa@example.org'))
                    check(path,201,'POST',json=dict(email='qa@example.org', article_code='QA001'))
                    reject=path+'/'+str(item.json()['id'])+'/reject'
                    check(reject,200,'POST',json={'reason':'QA'})
                    check(reject,409,'POST',json={'reason':'QA'})
            print('total',len(results),'failed',failed)
    raise SystemExit(bool(failed))
