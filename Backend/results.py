import sqlite3
from collections import defaultdict
from config import DB_PATH
import plotly.graph_objs as go
import dash
from dash import dcc, html, Input, Output
import dash_bootstrap_components as dbc
import plotly.colors
import csv
from fastapi import FastAPI
from starlette.middleware.wsgi import WSGIMiddleware
from starlette.middleware.cors import CORSMiddleware
from starlette.responses import RedirectResponse
from starlette.requests import Request
from starlette.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from fastapi import APIRouter

from fastapi import FastAPI
from starlette.middleware.wsgi import WSGIMiddleware
from starlette.responses import RedirectResponse
from starlette.requests import Request

def fetch_all_responses():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    c.execute("SELECT * FROM responses")
    rows = c.fetchall()
    columns = [desc[0] for desc in c.description]
    conn.close()
    return [dict(zip(columns, row)) for row in rows]

QUESTION_DIMENSIONS = {
    'q1': 'Code Generation & Accuracy',
    'q2': 'Code Generation & Accuracy',
    'q3': 'Code Generation & Accuracy',
    'q4': 'Code Generation & Accuracy',
    'q5': 'Testing & Quality Assurance',
    'q6': 'Testing & Quality Assurance',
    'q7': 'Testing & Quality Assurance',
    'q8': 'Testing & Quality Assurance',
    'q9': 'Testing & Quality Assurance',
    'q10': 'Documentation & Knowledge',
    'q11': 'Documentation & Knowledge',
    'q12': 'Documentation & Knowledge',
    'q13': 'Documentation & Knowledge',
    'q14': 'Workflow & Productivity',
    'q15': 'Workflow & Productivity',
    'q16': 'Workflow & Productivity',
    'q17': 'Workflow & Productivity',
    'q18': 'Workflow & Productivity',
    'q19': 'Workflow & Productivity',
}
question_colors = plotly.colors.qualitative.Plotly
choice_colors = plotly.colors.qualitative.Set2

def load_question_texts_from_csv(csv_path):
    question_texts = {}
    with open(csv_path, newline='', encoding='utf-8') as csvfile:
        reader = csv.DictReader(csvfile)
        for row in reader:
            question_texts[row['id']] = row['question']
    return question_texts

def run_dash_app():
    responses = fetch_all_responses()
    dimension_scores = defaultdict(list)
    question_scores = defaultdict(list)
    choice_counts = defaultdict(lambda: defaultdict(int))
    for resp in responses:
        for q in range(1, 20):
            qid = f"q{q}"
            dim = QUESTION_DIMENSIONS[qid]
            score = resp.get(f"{qid}_score")
            answer = resp.get(f"{qid}_answer")
            if score is not None:
                dimension_scores[dim].append(score)
                question_scores[qid].append(score)
            if answer:
                choice_counts[qid][answer] += 1
    app = dash.Dash(__name__, external_stylesheets=[dbc.themes.BOOTSTRAP], requests_pathname_prefix="/results/")
    dimensions = list(dimension_scores.keys())
    dim_values = [
        (sum(scores) / (len(scores) * 4) * 100) if scores else 0
        for scores in dimension_scores.values()
    ]

    has_data = len(dimensions) > 0

    questions_by_dim = {dim: [q for q, d in QUESTION_DIMENSIONS.items() if d == dim] for dim in dimensions}
    question_labels = {qid: qid for qid in QUESTION_DIMENSIONS}
    question_values = {qid: (sum(scores) / (len(scores) * 4) * 100 if scores else 0) for qid, scores in question_scores.items()}
    choice_labels = ['A', 'B', 'C', 'D']
    choice_values = {qid: [choice_counts[qid][label] for label in choice_labels] for qid in question_scores}
    question_texts = load_question_texts_from_csv('../Frontend/questions.csv')

    # Always include the radar chart, even if empty
    if has_data:
        radar_figure = go.Figure(
            data=[go.Scatterpolar(
                r=dim_values + [dim_values[0]],
                theta=dimensions + [dimensions[0]],
                fill='toself',
                name='Dimension Score',
                hoverinfo='text',
                text=[
                    f"{dim}: {val:.1f}%" for dim, val in zip(dimensions, dim_values)
                ] + [f"{dimensions[0]}: {dim_values[0]:.1f}%"]
            )],
            layout=go.Layout(
                polar=dict(radialaxis=dict(visible=True, range=[0, 100])),
                showlegend=False,
                title="Dimension Scores (%)"
            )
        )
    else:
        radar_figure = go.Figure(
            data=[go.Scatterpolar(r=[0], theta=["No Data"], fill='toself', name='No Data')],
            layout=go.Layout(
                polar=dict(radialaxis=dict(visible=True, range=[0, 100])),
                showlegend=False,
                title="Dimension Scores (%)"
            )
        )

    app.layout = dbc.Container([
        html.H2("Survey Results Drilldown (Interactive)"),
        dcc.Graph(id='dimension-radar', figure=radar_figure),

        # ✅ ADD THIS PLACEHOLDER (IMPORTANT)
        html.Div(
            dcc.Graph(id='questions-bar', figure=go.Figure()),
            style={"display": "none"}
        ),

        html.Div(
            "" if has_data else "No survey responses yet. Please submit a response to see analytics.",
            style={
                "fontSize": "18px",
                "color": "gray",
                "marginTop": "10px",
                "textAlign": "center"
            }
        ),
        html.Div(id='questions-bar-container'),
        html.Div(id='choices-bar-container'),
    ], fluid=True)

    @app.callback(
        Output('questions-bar-container', 'children'),
        Output('choices-bar-container', 'children'),
        Input('dimension-radar', 'clickData'),
        Input('questions-bar-container', 'children')
    )
    def update_questions_bar(clickData, prev_questions):
        import dash
        ctx = dash.callback_context
        if not ctx.triggered or not clickData:
            return html.Div("Click a dimension on the radar chart to see questions."), ""
        dim = clickData['points'][0]['theta']
        qids = questions_by_dim[dim]
        bar_fig = go.Figure()
        for i, qid in enumerate(qids):
            bar_fig.add_trace(go.Bar(
                x=[qid],
                y=[question_values[qid]],
                name=qid,
                marker_color=question_colors[i % len(question_colors)],
                hoverinfo='text',
                text=[f"{qid}: {question_values[qid]:.1f}%"]
            ))
        bar_fig.update_layout(
            title=f"Questions in {dim}",
            yaxis=dict(range=[0, 100]),
            barmode='group',
            legend_title="Questions"
        )
        legend = html.Div([
            html.Strong("Legend:")
        ] + [
            html.Div([
                html.Span(style={"display": "inline-block", "width": "16px", "height": "16px", "backgroundColor": question_colors[i % len(question_colors)], "marginRight": "4px"}),
                html.Span(f"{question_texts.get(qid, qid)}", style={"fontSize": "12px"})
            ], style={"marginBottom": "4px"}) for i, qid in enumerate(qids)
        ], style={"marginTop": "10px"})
        return html.Div([dcc.Graph(id='questions-bar', figure=bar_fig), legend]), ""

    @app.callback(
        Output('choices-bar-container', 'children'),
        Input('questions-bar', 'clickData')
    )
    def update_choices_bar(clickData):
        if not clickData:
            return "Click a question bar to see choice breakdown."
        qid = clickData['points'][0]['x']
        import csv
        score_map = {}
        with open('../Frontend/questions.csv', newline='', encoding='utf-8') as csvfile:
            reader = csv.DictReader(csvfile)
            for row in reader:
                if row['id'] == qid:
                    score_map = {
                        int(row['score_a']): row['choice_a'],
                        int(row['score_b']): row['choice_b'],
                        int(row['score_c']): row['choice_c'],
                        int(row['score_d']): row['choice_d'],
                    }
                    break
        score_counts = {score: 0 for score in score_map}
        for resp in fetch_all_responses():
            score = resp.get(f"{qid}_score")
            if score in score_counts:
                score_counts[score] += 1
        total = sum(score_counts.values())
        bar_fig = go.Figure()
        sorted_scores = sorted(score_map.keys())
        for i, score in enumerate(sorted_scores):
            pct = (score_counts[score] / total * 100) if total else 0
            bar_fig.add_trace(go.Bar(
                x=[f"Score {score}"],
                y=[pct],
                name=f"Score {score}",
                marker_color=choice_colors[i % len(choice_colors)],
                hoverinfo='text',
                text=[f"{pct:.1f}%"]
            ))
        bar_fig.update_layout(
            title=f"Choices for {qid} (by Score)",
            yaxis=dict(range=[0, 100]),
            barmode='group',
            legend_title="Scores"
        )
        legend = html.Div([
            html.Strong("Legend:")
        ] + [
            html.Div([
                html.Span(style={"display": "inline-block", "width": "16px", "height": "16px", "backgroundColor": choice_colors[i % len(choice_colors)], "marginRight": "4px"}),
                html.Span(f"Score {score}: {score_map[score]}", style={"fontSize": "12px"})
            ], style={"marginBottom": "4px"}) for i, score in enumerate(sorted_scores)
        ], style={"marginTop": "10px"})
        return html.Div([dcc.Graph(figure=bar_fig), legend])

    return app